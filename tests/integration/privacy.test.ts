import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// Route handlers read the session from cookies; hand them a real signed-in client instead.
const current: { client: SupabaseClient | null } = { client: null };
vi.mock("@/lib/db/server", () => ({
  createServerClient: async () => current.client,
}));

import * as employeeRoute from "@/app/api/employees/[id]/route";
import * as revealRoute from "@/app/api/employees/[id]/reveal/route";
import * as accessLogRoute from "@/app/api/employees/[id]/access-log/route";
import * as exportRoute from "@/app/api/payroll/checks/[id]/export/route";
import * as reviewRoute from "@/app/api/review/route";
import { encryptField } from "@/lib/crypto/fields";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
let stranger = ""; // in the org, not the manager's report, no login
const as = (role: Role) => {
  current.client = actors[role].client;
};
const count = (where: string) =>
  Number(
    sql(`select count(*) from access_log where org_id='${org}' and ${where}`),
  );
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new Request("http://t", { method: "POST", body: JSON.stringify(body) });

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture privacy')`,
  );
  const api = localClients();
  for (const role of ["employee", "manager", "hr", "payroll", "admin"] as const)
    actors[role] = await api.user(role, org);
  stranger = randomUUID();
  sql(`insert into employees(id,org_id,full_name) values ('${stranger}','${org}','Fixture stranger');
    update employees set manager_id='${actors.manager.employee}' where id='${actors.employee.employee}';
    insert into salary_records(org_id,employee_id,effective_from,gross_enc,approved_by)
    values ('${org}','${actors.employee.employee}',current_date - 40,'${encryptField("51000")}','${actors.hr.employee}');`);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("denied attempts are logged (PRV-3) and visible to the subject (PRV-4)", () => {
  test("a manager trying to reveal a report's salary gets 403; the employee sees the blocked attempt", async () => {
    as("manager");
    const res = await revealRoute.POST(
      post({ field: "gross", reason: "Checking what my team earns" }),
      params(actors.employee.employee),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Access denied" },
    });
    expect(
      count(
        `actor_id='${actors.manager.employee}' and subject_employee_id='${actors.employee.employee}' and field_name='gross' and action='denied'`,
      ),
    ).toBe(1);
    // Refused before any decryption: no reveal row at all.
    expect(count(`action='reveal'`)).toBe(0);

    as("employee");
    const log = await accessLogRoute.GET(
      new Request("http://t/x?filter=denied"),
      params(actors.employee.employee),
    );
    expect(log.status).toBe(200);
    expect(log.headers.get("cache-control")).toBe("no-store");
    const body = (await log.json()) as {
      entries: Record<string, unknown>[];
      summary: Record<string, number>;
    };
    expect(body.entries[0]).toMatchObject({
      actorName: "Fixture manager",
      actorRole: "manager",
      field: "Salary",
      action: "denied",
      reason: "Reveal not permitted for the manager role",
    });
    expect(body.summary.denied).toBeGreaterThanOrEqual(1);
  });

  test("a manager opening a non-report by id gets 404, never confirming the record exists, and it is logged", async () => {
    as("manager");
    const real = await employeeRoute.GET(
      new Request("http://t"),
      params(stranger),
    );
    const unknownId = randomUUID();
    const unknown = await employeeRoute.GET(
      new Request("http://t"),
      params(unknownId),
    );
    expect(real.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await real.json()).toEqual(await unknown.json());
    expect(
      count(
        `actor_id='${actors.manager.employee}' and subject_employee_id='${stranger}' and field_name='profile' and action='denied'`,
      ),
    ).toBe(1);
    // The unknown id is logged without a subject (nothing to link it to).
    expect(
      count(
        `actor_id='${actors.manager.employee}' and subject_employee_id is null and field_name='profile' and action='denied'`,
      ),
    ).toBe(1);
    // A report is still visible, and that view is logged as a view, not a denial.
    expect(
      (
        await employeeRoute.GET(
          new Request("http://t"),
          params(actors.employee.employee),
        )
      ).status,
    ).toBe(200);
  });

  test("access logs: self or HR/admin; others get 403 and are logged; payroll reads only its own", async () => {
    as("employee");
    const other = await accessLogRoute.GET(
      new Request("http://t"),
      params(actors.manager.employee),
    );
    expect(other.status).toBe(403);
    expect(
      count(
        `actor_id='${actors.employee.employee}' and subject_employee_id='${actors.manager.employee}' and field_name='access_log' and action='denied'`,
      ),
    ).toBe(1);
    for (const role of ["hr", "admin"] as const) {
      as(role);
      expect(
        (
          await accessLogRoute.GET(
            new Request("http://t"),
            params(actors.employee.employee),
          )
        ).status,
      ).toBe(200);
    }
    as("payroll");
    expect(
      (
        await accessLogRoute.GET(
          new Request("http://t"),
          params(actors.employee.employee),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await accessLogRoute.GET(
          new Request("http://t"),
          params(actors.payroll.employee),
        )
      ).status,
    ).toBe(200);
    as("manager");
    expect(
      (
        await accessLogRoute.GET(
          new Request("http://t"),
          params(actors.employee.employee),
        )
      ).status,
    ).toBe(403);
  });

  test("a browser session cannot write denied rows or read someone else's log through the database", async () => {
    const { client, employee } = actors.employee;
    const fake = await client.rpc(
      "log_denied_access" as never,
      {
        p_user: randomUUID(),
        p_subject: actors.manager.employee,
        p_field: "gross",
        p_reason: "fake",
      } as never,
    );
    expect(fake.error).not.toBeNull();
    const rows = await client.rpc("subject_access_log", {
      p_subject: actors.manager.employee,
    });
    expect(rows.error?.code).toBe("42501");
    const own = await client.rpc("subject_access_log", { p_subject: employee });
    expect(own.error).toBeNull();
  });

  test("bulk routes refuse other roles and log it: payroll export, review queue", async () => {
    as("employee");
    const exp = await exportRoute.GET(
      new Request("http://t/x?format=generic"),
      params(randomUUID()),
    );
    expect(exp.status).toBe(403);
    expect(
      count(
        `actor_id='${actors.employee.employee}' and subject_employee_id is null and field_name='payroll_export' and action='denied'`,
      ),
    ).toBe(1);
    as("payroll");
    const review = await reviewRoute.GET(new Request("http://t/api/review"));
    expect(review.status).toBe(403);
    expect(
      count(
        `actor_id='${actors.payroll.employee}' and field_name='review_items' and action='denied'`,
      ),
    ).toBe(1);
  });
});

describe("access log API (PRV-4)", () => {
  test("newest first, filtered and paged with a cursor; names and roles shown", async () => {
    const subject = actors.employee.employee;
    sql(`select append_access('${org}','${actors.payroll.employee}','${subject}','bank_account','reveal','Bank file check one');
      select append_access('${org}','${actors.hr.employee}','${subject}','pan','reveal','Statutory filing two');
      select append_access('${org}',null,'${subject}','bank_account,pan,gross','export','Payroll export 2026-12 generic');`);
    as("employee");
    const page1 = (await (
      await accessLogRoute.GET(
        new Request("http://t/x?limit=2"),
        params(subject),
      )
    ).json()) as {
      entries: {
        id: number;
        action: string;
        actorName: string;
        field: string;
      }[];
      nextBefore: number | null;
    };
    expect(page1.entries.map((e) => e.action)).toEqual(["export", "reveal"]);
    expect(page1.entries[0]).toMatchObject({
      actorName: "System",
      field: "Bank account, PAN and salary (payroll export)",
    });
    expect(page1.nextBefore).toBe(page1.entries[1]?.id);
    const page2 = (await (
      await accessLogRoute.GET(
        new Request(`http://t/x?limit=2&before=${page1.nextBefore}`),
        params(subject),
      )
    ).json()) as { entries: { id: number }[] };
    expect(
      page2.entries.every((e) => e.id < (page1.nextBefore as number)),
    ).toBe(true);
    const reveals = (await (
      await accessLogRoute.GET(
        new Request("http://t/x?filter=reveal"),
        params(subject),
      )
    ).json()) as {
      entries: { action: string; actorRole: string }[];
      summary: Record<string, number>;
    };
    expect(reveals.entries.map((e) => e.actorRole)).toEqual(["hr", "payroll"]);
    expect(reveals.summary).toMatchObject({ reveals: 2, exports: 1 });
    expect(
      (
        await accessLogRoute.GET(
          new Request("http://t/x?filter=nonsense"),
          params(subject),
        )
      ).status,
    ).toBe(422);
  });
});
