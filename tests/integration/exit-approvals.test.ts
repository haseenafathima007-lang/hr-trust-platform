import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { runOffboarding } from "@/jobs/offboarding";
import { performAction } from "@/lib/actions/handlers";
import { issueToken } from "@/lib/actions/tokens";
import { submitLeave } from "@/lib/approvals/service";
import type { EmployeeContext } from "@/lib/employees/service";
import { scheduleOffboarding } from "@/lib/privacy/service";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

// Phase 6 verification B1: someone who has left must not keep approval access through action
// links, including links that would be issued after their exit.
const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
const ctxOf = (role: Role): EmployeeContext => ({
  supabase: actors[role].client as EmployeeContext["supabase"],
  orgId: org,
  employeeId: actors[role].employee,
  role,
});
const today = sql(`select (now() at time zone 'Asia/Kolkata')::date`);
/** A Monday at least `weeks` weeks ahead, so the request is a plain working-day request. */
const monday = (weeks: number) =>
  sql(
    `select (d + ((8 - extract(isodow from d)::int) % 7))::date from (select '${today}'::date + ${weeks * 7} as d) x`,
  );
const otherManager = randomUUID();
const otherReport = randomUUID();
let leaveA = "";

const liveTokens = (recipient: string) =>
  Number(
    sql(
      `select count(*) from action_tokens where org_id='${org}' and recipient_employee_id='${recipient}' and revoked_at is null and used_at is null`,
    ),
  );
const approverOf = (id: string) =>
  sql(`select current_approver_id from leave_requests where id='${id}'`);

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name,settings) values ('${org}','RLS fixture exit approvals','{"retention":{"personalYears":1,"payrollYears":8}}')`,
  );
  const api = localClients();
  for (const role of ["employee", "manager", "hr"] as const)
    actors[role] = await api.user(role, org);
  const type = randomUUID();
  const year = Number(today.slice(0, 4));
  sql(`update employees set manager_id='${actors.manager.employee}', date_of_joining='2024-01-01' where id='${actors.employee.employee}';
    update employees set date_of_joining='2024-01-01' where id='${actors.manager.employee}';
    insert into leave_types(id,org_id,code,name,annual_quota) values ('${type}','${org}','EL','Earned',30);
    insert into leave_balances(org_id,employee_id,leave_type_id,year,balance)
      select '${org}','${actors.employee.employee}','${type}',y,30 from unnest(array[${year},${year + 1}]) y;
    insert into employees(id,org_id,full_name) values ('${otherManager}','${org}','Fixture other manager');
    insert into employees(id,org_id,full_name,manager_id) values ('${otherReport}','${org}','Fixture other report','${otherManager}');
    insert into delegations(org_id,approver_id,delegate_id,start_date,end_date)
      values ('${org}','${otherManager}','${actors.manager.employee}','${today}'::date - 1,'${today}'::date + 60);`);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("approvals after an approver leaves (PRV-5, T2)", () => {
  test("before the exit, the manager holds the approval links", async () => {
    const r = await submitLeave(ctxOf("employee"), {
      leaveType: "EL",
      startDate: monday(5),
      endDate: monday(5),
    });
    expect(r).toMatchObject({ status: "pending", via: "manager" });
    leaveA = r.id;
    expect(liveTokens(actors.manager.employee)).toBe(2);
    // The delegate today is the manager (still active).
    expect(
      sql(`select approver from leave_route('${otherReport}', '${today}')`),
    ).toBe(actors.manager.employee);
  });

  test("the job moves waiting requests to HR with fresh links, and the leaver's links stop working", async () => {
    await scheduleOffboarding(ctxOf("hr"), actors.manager.employee, {
      exitDate: today,
    });
    const oldLink = sql(
      `select link_url from notifications where org_id='${org}' and recipient_employee_id='${actors.manager.employee}' order by sent_at desc limit 1`,
    ).split("/a/")[1] as string;
    expect(await runOffboarding({ today, orgId: org })).toMatchObject({
      revoked: 1,
      rerouted: 1,
      failed: 0,
    });
    expect(approverOf(leaveA)).toBe(actors.hr.employee);
    expect(liveTokens(actors.manager.employee)).toBe(0);
    expect(liveTokens(actors.hr.employee)).toBe(2);
    expect(
      Number(
        sql(
          `select count(*) from audit_log where org_id='${org}' and entity_id='${leaveA}' and action='leave_rerouted'`,
        ),
      ),
    ).toBe(1);
    expect(await performAction(oldLink, { choice: "approve" })).toMatchObject({
      ok: false,
      code: "REVOKED",
    });
    // Idempotent: nothing left to move.
    expect(await runOffboarding({ today, orgId: org })).toMatchObject({
      revoked: 0,
      rerouted: 0,
    });
  });

  test("new requests skip the leaver, as manager and as delegate", async () => {
    const r = await submitLeave(ctxOf("employee"), {
      leaveType: "EL",
      startDate: monday(7),
      endDate: monday(7),
    });
    expect(r).toMatchObject({ status: "pending", via: "hr" });
    expect(approverOf(r.id)).toBe(actors.hr.employee);
    expect(liveTokens(actors.manager.employee)).toBe(0);
    // The delegation to the leaver is ignored: the other manager decides again.
    expect(
      sql(
        `select approver||'|'||via from leave_route('${otherReport}', '${today}')`,
      ),
    ).toBe(`${otherManager}|manager`);
  });

  test("a link issued to the leaver by any path is refused, and the request stays undecided", async () => {
    const { url } = await issueToken({
      orgId: org,
      purpose: "approve",
      subjectId: leaveA,
      recipientEmployeeId: actors.manager.employee,
    });
    const result = await performAction(url.split("/a/")[1] as string, {
      choice: "approve",
    });
    expect(result).toMatchObject({ ok: false, code: "REVOKED" });
    expect(
      sql(
        `select status||'|'||coalesce(decided_by::text,'-') from leave_requests where id='${leaveA}'`,
      ),
    ).toMatch(/^(pending|escalated)\|-$/);
  });
});
