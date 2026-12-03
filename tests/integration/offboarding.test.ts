import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const current: { client: SupabaseClient | null } = { client: null };
vi.mock("@/lib/db/server", () => ({
  createServerClient: async () => current.client,
}));

import * as offboardRoute from "@/app/api/employees/[id]/offboard/route";
import { runOffboarding } from "@/jobs/offboarding";
import { issueToken } from "@/lib/actions/tokens";
import { verifyChain } from "@/lib/audit";
import { encryptField, hashForDuplicate } from "@/lib/crypto/fields";
import { createAdminClient } from "@/lib/db/admin";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
let leaverUser = "";
let leaverEmail = "";
const password = `pw-${randomUUID()}`;
const today = sql(`select (now() at time zone 'Asia/Kolkata')::date`);
let anonymizeAfter = "";
const count = (q: string) => Number(sql(q));
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new Request("http://t", { method: "POST", body: JSON.stringify(body) });

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name,settings) values ('${org}','RLS fixture offboarding','{"retention":{"personalYears":2,"payrollYears":5}}')`,
  );
  const api = localClients();
  for (const role of ["employee", "manager", "hr", "admin"] as const)
    actors[role] = await api.user(role, org);
  const leaver = actors.employee.employee;
  leaverUser = sql(`select id from profiles where employee_id='${leaver}'`);
  leaverEmail = sql(`select email from auth.users where id='${leaverUser}'`);
  const reset = await api.service.auth.admin.updateUserById(leaverUser, {
    password,
  });
  if (reset.error) throw reset.error;
  const type = randomUUID();
  const leave = randomUUID();
  sql(`update employees set manager_id='${actors.manager.employee}', email='leaver.fixture@example.com', phone='+919000077777',
      date_of_birth='1990-01-01', gender='F', address='1 Fixture Road', emergency_contact_name='Fixture Contact',
      emergency_contact_phone='+919000088888', date_of_joining='2024-01-15', employee_code='FX-001' where id='${leaver}';
    insert into employee_sensitive(employee_id,org_id,pan_enc,pan_last4,pan_hash,aadhaar_enc,aadhaar_last4,bank_account_enc,bank_account_last4,bank_account_hash,ifsc)
    values ('${leaver}','${org}','${encryptField("FAKEP0009Z")}','009Z','h1','${encryptField("000000000009")}','0009','${encryptField("000099990009")}','0009','${hashForDuplicate("000099990009")}','DEMO0000109');
    insert into salary_records(org_id,employee_id,effective_from,gross_enc) values ('${org}','${leaver}','2025-01-01','${encryptField("42000")}');
    insert into attendance(org_id,employee_id,date,status) values ('${org}','${leaver}','2026-11-02','present');
    insert into leave_types(id,org_id,code,name) values ('${type}','${org}','CL','Casual');
    insert into leave_requests(id,org_id,employee_id,leave_type_id,start_date,end_date,days,status)
    values ('${leave}','${org}','${leaver}','${type}','2027-01-04','2027-01-04',1,'submitted');
    insert into change_requests(org_id,employee_id,field_name,new_value_enc,new_value_last4,new_value_hash)
    values ('${org}','${leaver}','pan','${encryptField("FAKEP0010Z")}','010Z','h2');
    select append_access('${org}','${actors.hr.employee}','${leaver}','pan','reveal','Fixture reveal before exit');`);
  // Tokens to the leaver (nudge), about the leaver (nudge subject), and about their leave request.
  await issueToken({
    orgId: org,
    purpose: "nudge",
    subjectId: leaver,
    recipientEmployeeId: leaver,
  });
  await issueToken({
    orgId: org,
    purpose: "approve",
    subjectId: leave,
    recipientEmployeeId: actors.manager.employee,
  });
  await issueToken({
    orgId: org,
    purpose: "reject",
    subjectId: leave,
    recipientEmployeeId: actors.manager.employee,
  });
}, 60_000);

afterAll(async () => {
  // The job may have deleted the leaver's login already; remove it if not.
  await createAdminClient()
    .auth.admin.deleteUser(leaverUser)
    .catch(() => null);
  resetFixtures(org);
});

describe("offboard route (PRV-5)", () => {
  const leaver = () => actors.employee.employee;

  test("only hr/admin, never yourself, valid dates only; refusals are logged", async () => {
    current.client = actors.manager.client;
    const manager = await offboardRoute.POST(
      post({ exitDate: today }),
      params(leaver()),
    );
    expect(manager.status).toBe(403);
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.manager.employee}' and field_name='offboarding' and action='denied'`,
      ),
    ).toBe(1);
    current.client = actors.hr.client;
    const self = await offboardRoute.POST(
      post({ exitDate: today }),
      params(actors.hr.employee),
    );
    expect(self.status).toBe(422);
    const early = await offboardRoute.POST(
      post({ exitDate: "2023-12-31" }),
      params(leaver()),
    );
    expect(early.status).toBe(422);
    expect(
      ((await early.json()) as { error: { message: string } }).error.message,
    ).toBe("The exit date is before the joining date");
    for (const exitDate of ["2026-02-30", "tomorrow", ""])
      expect(
        (await offboardRoute.POST(post({ exitDate }), params(leaver()))).status,
      ).toBe(422);
    // Direct writes are closed: changes go through offboard_employee() (audited).
    const direct = await actors.hr.client
      .from("offboarding")
      .insert({ org_id: org, employee_id: leaver(), exit_date: today });
    expect(direct.error?.code).toBe("42501");
    expect(
      count(`select count(*) from offboarding where org_id='${org}'`),
    ).toBe(0);
  });

  test("HR schedules: exit date set, retention dates from the org settings, audit-logged", async () => {
    current.client = actors.hr.client;
    const res = await offboardRoute.POST(
      post({ exitDate: today }),
      params(leaver()),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, string>;
    const plus = (years: number) =>
      sql(`select ('${today}'::date + interval '${years} years')::date`);
    anonymizeAfter = plus(2);
    expect(body).toMatchObject({
      exitDate: today,
      anonymizeAfter,
      payrollRetainUntil: plus(5),
    });
    expect(
      sql(
        `select exit_date||'|'||anonymize_after||'|'||payroll_retain_until||'|'||scheduled_by from offboarding where employee_id='${leaver()}'`,
      ),
    ).toBe(`${today}|${anonymizeAfter}|${plus(5)}|${actors.hr.employee}`);
    expect(
      sql(`select date_of_exit from employees where id='${leaver()}'`),
    ).toBe(today);
    expect(sql(`select status from employees where id='${leaver()}'`)).toBe(
      "active",
    );
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and entity_id='${leaver()}' and action='offboarding_scheduled'`,
      ),
    ).toBe(1);
  });
});

describe("offboarding job (PRV-5)", () => {
  const leaver = () => actors.employee.employee;
  const logs = () =>
    count(`select count(*) from access_log where org_id='${org}'`) +
    count(`select count(*) from audit_log where org_id='${org}'`);

  test("on the exit date: tokens revoked, login disabled, sessions gone, login blocked", async () => {
    const session = actors.employee.client;
    expect((await session.rpc("auth_org_id")).data).toBe(org);
    const before = await (
      await import("@supabase/supabase-js")
    )
      .createClient(
        "http://127.0.0.1:55321",
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
        {
          auth: { persistSession: false, autoRefreshToken: false },
        },
      )
      .auth.signInWithPassword({ email: leaverEmail, password });
    expect(before.error).toBeNull();
    expect(
      count(`select count(*) from auth.sessions where user_id='${leaverUser}'`),
    ).toBeGreaterThan(0);

    expect(await runOffboarding({ today, orgId: org })).toEqual({
      revoked: 1,
      rerouted: 0,
      anonymized: 0,
      failed: 0,
    });
    expect(sql(`select status from employees where id='${leaver()}'`)).toBe(
      "exited",
    );
    expect(
      count(
        `select count(*) from action_tokens where org_id='${org}' and revoked_at is null`,
      ),
    ).toBe(0);
    expect(
      count(`select count(*) from action_tokens where org_id='${org}'`),
    ).toBe(3);
    expect(
      sql(`select role||'|'||disabled from profiles where id='${leaverUser}'`),
    ).toBe("employee|true");
    expect(
      count(`select count(*) from auth.sessions where user_id='${leaverUser}'`),
    ).toBe(0);
    // The old access token no longer resolves to a profile, so RLS returns nothing.
    expect((await session.rpc("auth_org_id")).data).toBeNull();
    expect((await session.from("employees").select("id")).data).toEqual([]);
    const after = await (
      await import("@supabase/supabase-js")
    )
      .createClient(
        "http://127.0.0.1:55321",
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
        {
          auth: { persistSession: false, autoRefreshToken: false },
        },
      )
      .auth.signInWithPassword({ email: leaverEmail, password });
    expect(after.error).not.toBeNull();
    expect(
      sql(
        `select after->>'tokens_revoked' from audit_log where org_id='${org}' and entity_id='${leaver()}' and action='offboarding_access_revoked'`,
      ),
    ).toBe("3");
    // Rescheduling after access is revoked is refused.
    current.client = actors.hr.client;
    expect(
      (await offboardRoute.POST(post({ exitDate: today }), params(leaver())))
        .status,
    ).toBe(409);
  });

  test("idempotent: a second run on the same day changes nothing", async () => {
    const before = logs();
    expect(await runOffboarding({ today, orgId: org })).toEqual({
      revoked: 0,
      rerouted: 0,
      anonymized: 0,
      failed: 0,
    });
    expect(logs()).toBe(before);
  });

  test("after the retention period: personal fields removed, work records and logs kept", async () => {
    const kept = {
      leave: count(
        `select count(*) from leave_requests where employee_id='${leaver()}'`,
      ),
      attendance: count(
        `select count(*) from attendance where employee_id='${leaver()}'`,
      ),
      salary: count(
        `select count(*) from salary_records where employee_id='${leaver()}'`,
      ),
      access: count(`select count(*) from access_log where org_id='${org}'`),
      audit: count(`select count(*) from audit_log where org_id='${org}'`),
    };
    const dayBefore = sql(`select ('${anonymizeAfter}'::date - 1)::text`);
    expect(
      (await runOffboarding({ today: dayBefore, orgId: org })).anonymized,
    ).toBe(0);
    expect(await runOffboarding({ today: anonymizeAfter, orgId: org })).toEqual(
      {
        revoked: 0,
        rerouted: 0,
        anonymized: 1,
        failed: 0,
      },
    );
    expect(
      sql(
        `select concat_ws('|', full_name, coalesce(email,'-'), coalesce(phone,'-'), coalesce(address,'-'), coalesce(date_of_birth::text,'-'), coalesce(gender,'-'), coalesce(emergency_contact_name,'-'), coalesce(emergency_contact_phone,'-'), employee_code, status) from employees where id='${leaver()}'`,
      ),
    ).toBe(
      `Former employee ${leaver().slice(0, 8)}|-|-|-|-|-|-|-|FX-001|exited`,
    );
    expect(
      sql(
        `select concat_ws('|', coalesce(pan_enc,'-'), coalesce(pan_last4,'-'), coalesce(pan_hash,'-'), coalesce(aadhaar_enc,'-'), coalesce(aadhaar_last4,'-'), coalesce(bank_account_enc,'-'), coalesce(bank_account_last4,'-'), coalesce(ifsc,'-'), bank_account_hash is not null) from employee_sensitive where employee_id='${leaver()}'`,
      ),
    ).toBe("-|-|-|-|-|-|-|-|t");
    expect(
      sql(
        `select count(*) filter (where new_value_enc is not null or new_value_last4 is not null) from change_requests where employee_id='${leaver()}'`,
      ),
    ).toBe("0");
    expect({
      leave: count(
        `select count(*) from leave_requests where employee_id='${leaver()}'`,
      ),
      attendance: count(
        `select count(*) from attendance where employee_id='${leaver()}'`,
      ),
      salary: count(
        `select count(*) from salary_records where employee_id='${leaver()}'`,
      ),
    }).toEqual({
      leave: kept.leave,
      attendance: kept.attendance,
      salary: kept.salary,
    });
    // Logs are never deleted (the job only appends its audit entries).
    expect(count(`select count(*) from access_log where org_id='${org}'`)).toBe(
      kept.access,
    );
    expect(count(`select count(*) from audit_log where org_id='${org}'`)).toBe(
      kept.audit + 1,
    );
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and subject_employee_id='${leaver()}' and reason='Fixture reveal before exit'`,
      ),
    ).toBe(1);
    // The login (and its email) is gone; the profile went with it.
    expect(
      count(`select count(*) from auth.users where id='${leaverUser}'`),
    ).toBe(0);
    expect(
      count(`select count(*) from profiles where employee_id='${leaver()}'`),
    ).toBe(0);
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and entity_id='${leaver()}' and action='employee_anonymized'`,
      ),
    ).toBe(1);
    // Idempotent, and both hash chains are still intact.
    expect(
      (await runOffboarding({ today: anonymizeAfter, orgId: org })).anonymized,
    ).toBe(0);
    const admin = createAdminClient();
    expect(
      (await verifyChain({ client: admin, orgId: org, table: "audit_log" })).ok,
    ).toBe(true);
    expect(
      (await verifyChain({ client: admin, orgId: org, table: "access_log" }))
        .ok,
    ).toBe(true);
  });
});
