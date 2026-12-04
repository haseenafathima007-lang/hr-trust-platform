import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getOutbox } from "@/lib/notify/console";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

// Phase 8 security review: F1 (outbox), F2 (unlogged reads of contact and private details).
const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
let stranger = "";
const count = (where: string) =>
  Number(
    sql(`select count(*) from access_log where org_id='${org}' and ${where}`),
  );

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture security review')`,
  );
  const api = localClients();
  for (const role of ["employee", "manager", "hr", "payroll"] as const)
    actors[role] = await api.user(role, org);
  stranger = randomUUID();
  sql(`insert into employees(id,org_id,full_name,email,phone) values ('${stranger}','${org}','Fixture stranger','stranger.fixture@example.com','+919000055555');
    update employees set manager_id='${actors.manager.employee}', email='esha.review@example.com', phone='+919000044444',
      date_of_birth='1994-04-04', address='4 Fixture Lane' where id='${actors.employee.employee}';
    insert into notifications(org_id,recipient_employee_id,channel,subject,body,link_url) values
      ('${org}','${actors.manager.employee}','email','For the manager','Approve: http://x/a/AAAA','http://x/a/AAAA'),
      ('${org}','${actors.employee.employee}','email','For the employee','Your leave was approved',null);`);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("F2: contact and private details are read only through logged functions", () => {
  test("no role can select email or phone directly", async () => {
    for (const role of ["employee", "manager", "hr", "payroll"] as const) {
      const r = await actors[role].client
        .from("employees")
        .select("id,email,phone")
        .eq("org_id", org);
      expect(r.error?.code, role).toBe("42501");
      // Other work columns still read normally.
      expect(
        (
          await actors[role].client
            .from("employees")
            .select("id,full_name")
            .eq("org_id", org)
        ).error,
        role,
      ).toBeNull();
    }
  });

  test("profile_details logs one 'profile' row per read by someone else, and none for yourself", async () => {
    const e = actors.employee.employee;
    const hr = await actors.hr.client.rpc("profile_details", { target: e });
    expect(hr.data?.[0]).toMatchObject({
      email: "esha.review@example.com",
      date_of_birth: "1994-04-04",
      address: "4 Fixture Lane",
    });
    expect(
      count(
        `actor_id='${actors.hr.employee}' and subject_employee_id='${e}' and field_name='profile' and action='view'`,
      ),
    ).toBe(1);

    const mgr = await actors.manager.client.rpc("profile_details", {
      target: e,
    });
    expect(mgr.data?.[0]).toMatchObject({
      phone: "+919000044444",
      date_of_birth: null,
      address: null,
    });
    expect(
      count(
        `actor_id='${actors.manager.employee}' and subject_employee_id='${e}' and field_name='profile' and action='view'`,
      ),
    ).toBe(1);

    const other = await actors.manager.client.rpc("profile_details", {
      target: stranger,
    });
    expect(other.data).toEqual([]);
    expect(
      count(
        `actor_id='${actors.manager.employee}' and subject_employee_id='${stranger}' and field_name='profile' and action='denied'`,
      ),
    ).toBe(1);

    const before = count(`actor_id='${e}'`);
    const self = await actors.employee.client.rpc("profile_details", {
      target: e,
    });
    expect(self.data?.[0]?.email).toBe("esha.review@example.com");
    expect(count(`actor_id='${e}'`)).toBe(before);
  });

  test("employee_private_details is logged when HR uses it directly", async () => {
    const r = await actors.hr.client.rpc("employee_private_details", {
      target: actors.employee.employee,
    });
    expect(r.data?.[0]?.address).toBe("4 Fixture Lane");
    expect(
      count(
        `actor_id='${actors.hr.employee}' and field_name='private_details' and action='view'`,
      ),
    ).toBe(1);
  });

  test("the whole-record ingestion readers are not callable from a browser session", async () => {
    const hr = actors.hr.client;
    for (const [fn, args] of [
      ["ingest_employee_snapshot", { p_employee: actors.employee.employee }],
      [
        "ingest_candidates",
        {
          p_emails: ["esha.review@example.com"],
          p_phones: [],
          p_codes: [],
          p_pan_hashes: [],
          p_bank_hashes: [],
          p_dobs: [],
        },
      ],
      ["ingest_row_payload", { p_rows: [] }],
      [
        "ingest_employee_snapshot_for",
        { p_user: randomUUID(), p_employee: actors.employee.employee },
      ],
      [
        "ingest_candidates_for",
        {
          p_user: randomUUID(),
          p_emails: [],
          p_phones: [],
          p_codes: [],
          p_pan_hashes: [],
          p_bank_hashes: [],
          p_dobs: [],
        },
      ],
    ] as const) {
      const r = await hr.rpc(fn as never, args as never);
      expect(r.error, fn).not.toBeNull();
    }
    // Manager lookup by email returns only ids for emails HR already has; other roles are refused.
    const ids = await hr.rpc("ingest_employee_ids_by_email", {
      p_emails: ["esha.review@example.com"],
    });
    expect(ids.data).toEqual([
      { id: actors.employee.employee, email: "esha.review@example.com" },
    ]);
    expect(
      (
        await actors.employee.client.rpc("ingest_employee_ids_by_email", {
          p_emails: [],
        })
      ).error?.code,
    ).toBe("42501");
  });
});

describe("F1: the development outbox shows people only their own links", () => {
  test("filtered by recipient for non-staff; HR sees all", async () => {
    const mine = await getOutbox(org, actors.employee.employee);
    expect(mine.map((m) => m.subject)).toEqual(["For the employee"]);
    expect(JSON.stringify(mine)).not.toContain("/a/AAAA");
    const all = await getOutbox(org);
    expect(all.map((m) => m.subject).sort()).toEqual([
      "For the employee",
      "For the manager",
    ]);
  });
});
