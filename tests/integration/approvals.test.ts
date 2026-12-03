import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { performAction } from "@/lib/actions/handlers";
import { verifyToken } from "@/lib/actions/tokens";
import { addDays, istToday, weekday } from "@/lib/approvals/dates";
import { resolveApprover } from "@/lib/approvals/routing";
import {
  DEFAULT_RULE,
  evaluateRules,
  ruleMatches,
  type RuleContext,
} from "@/lib/approvals/rules";
import {
  cancelLeave,
  createPolicy,
  decideLeave,
  getLeave,
  submitLeave,
  type ApprovalContext,
} from "@/lib/approvals/service";
import { workingDays } from "@/lib/approvals/working-days";
import { runEscalations } from "@/jobs/escalations";
import { localClients, resetFixtures, sql } from "./helpers/db";

const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
let esha: Actor, teammate: Actor, manager: Actor, senior: Actor, hr: Actor;
let service: ReturnType<typeof localClients>["service"];
const ctxOf = (a: Actor, role: ApprovalContext["role"]): ApprovalContext => ({
  supabase: a.client as ApprovalContext["supabase"],
  orgId: org,
  employeeId: a.employee,
  role,
});
const count = (q: string) => Number(sql(q));

// A Monday at least two weeks out, so every test range is in the future and on known weekdays.
// Ranges may cross into next year, so balances exist for both years.
const today = istToday();
const monday = addDays(today, 14 + ((8 - weekday(today)) % 7));
const day = (n: number) => addDays(monday, n);
const year = Number(monday.slice(0, 4));

/** Approve/reject URLs from the newest approval message sent to `recipient`. */
function latestLinks(recipient: string) {
  const body = sql(
    `select body from notifications where org_id='${org}' and recipient_employee_id='${recipient}' and body like '%Approve: %' order by sent_at desc limit 1`,
  );
  const approve = /Approve: \S*\/a\/([A-Za-z0-9_-]{43})/.exec(body)?.[1];
  const reject = /Reject: \S*\/a\/([A-Za-z0-9_-]{43})/.exec(body)?.[1];
  if (!approve || !reject) throw new Error("No approval links found");
  return { approve, reject };
}
const balance = (who: string, code: string) =>
  Number(
    sql(
      `select b.balance from leave_balances b join leave_types t on t.id=b.leave_type_id where b.employee_id='${who}' and t.code='${code}' and b.year=${year}`,
    ),
  );

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture approvals')`,
  );
  const api = localClients();
  service = api.service;
  esha = await api.user("employee", org);
  teammate = await api.user("employee", org);
  manager = await api.user("manager", org);
  senior = await api.user("manager", org);
  hr = await api.user("hr", org);
  sql(`update employees set manager_id='${manager.employee}' where id in ('${esha.employee}','${teammate.employee}');
    update employees set manager_id='${senior.employee}' where id='${manager.employee}';
    insert into leave_types(org_id,code,name,annual_quota) values ('${org}','CL','Casual leave',12),('${org}','SL','Sick leave',10),('${org}','LOP','Loss of pay',0);
    insert into leave_balances(org_id,employee_id,leave_type_id,year,balance)
      select '${org}', e.id, t.id, y, 10 from employees e cross join leave_types t cross join (values (${year}), (${year + 1})) as yrs(y)
      where e.org_id='${org}' and t.org_id='${org}' and t.code in ('CL','SL');
    insert into policy_rules(org_id,name,priority,rule) values ('${org}','One-day casual leave',1,'${JSON.stringify(DEFAULT_RULE)}');`);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("SQL and TypeScript agree", () => {
  test("working days", async () => {
    sql(
      `insert into holidays(org_id,date,name) values ('${org}','${day(2)}','Fixture holiday')`,
    );
    for (const [a, b] of [
      [0, 4],
      [0, 13],
      [3, 7],
      [5, 6],
      [2, 2],
    ] as const) {
      const { data } = await service.rpc("leave_working_dates", {
        p_org: org,
        p_start: day(a),
        p_end: day(b),
      });
      expect((data as string[]).length, `${day(a)}..${day(b)}`).toBe(
        workingDays(day(a), day(b), [day(2)]),
      );
    }
    sql(`delete from holidays where org_id='${org}'`);
  });

  test("rule matching on a grid of contexts", async () => {
    const rules = [
      DEFAULT_RULE,
      {
        action: "route_to_hr",
        when: { minNoticeDays: 5, leaveTypes: ["SL", "CL"] },
      },
      { action: "auto_approve", when: {} },
    ] as const;
    for (const rule of rules)
      for (const days of [0.5, 1, 2])
        for (const balance of [null, 0.5, 5])
          for (const [teamSize, away] of [
            [1, 0],
            [10, 2],
            [10, 3],
            [3, 1],
          ])
            for (const code of ["CL", "SL"])
              for (const noticeDays of [0, 5]) {
                const ctx: RuleContext = {
                  leaveTypeCode: code,
                  days,
                  balance,
                  teamSize: teamSize as number,
                  teamOnLeaveThatDay: away as number,
                  noticeDays,
                };
                const { data } = await service.rpc("leave_rule_matches", {
                  rule,
                  ctx,
                });
                expect(data, JSON.stringify({ rule, ctx })).toBe(
                  ruleMatches(rule as never, ctx),
                );
              }
  }, 60_000);

  test("routing with and without a delegate", async () => {
    const sqlRoute = async (who: string) =>
      (await service.rpc("leave_route", { p_employee: who, p_date: today }))
        .data?.[0];
    expect(await sqlRoute(esha.employee)).toEqual({
      approver: manager.employee,
      via: "manager",
    });
    expect(
      resolveApprover(
        { id: esha.employee, managerId: manager.employee },
        today,
        [],
        [hr.employee],
      ),
    ).toEqual({ approverId: manager.employee, via: "manager" });
    expect(await sqlRoute(senior.employee)).toEqual({
      approver: hr.employee,
      via: "hr",
    });
  });
});

describe("submit and decide", () => {
  test("auto-approve path deducts balance, writes attendance and records the rule", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "CL",
      startDate: day(0),
      endDate: day(0),
    });
    expect(r).toMatchObject({ status: "auto_approved", days: 1 });
    expect(balance(esha.employee, "CL")).toBe(9);
    expect(
      sql(
        `select status from attendance where employee_id='${esha.employee}' and date='${day(0)}'`,
      ),
    ).toBe("leave");
    expect(
      sql(
        `select p.name from leave_requests r join policy_rules p on p.id=r.auto_rule_id where r.id='${r.id}'`,
      ),
    ).toBe("One-day casual leave");
    const { timeline } = await getLeave(ctxOf(esha, "employee"), r.id);
    expect(timeline.map((t) => t.action)).toEqual([
      "leave_submitted",
      "leave_auto_approved",
    ]);
    expect(timeline[1]?.detail).toMatchObject({
      rule_name: "One-day casual leave",
    });
    expect(
      count(`select count(*) from action_tokens where subject_id='${r.id}'`),
    ).toBe(0);
  });

  test("overlapping requests are rejected", async () => {
    await expect(
      submitLeave(ctxOf(esha, "employee"), {
        leaveType: "SL",
        startDate: day(0),
        endDate: day(1),
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      submitLeave(ctxOf(esha, "employee"), {
        leaveType: "CL",
        startDate: day(5),
        endDate: day(6),
      }),
    ).rejects.toMatchObject({ status: 422 }); // weekend only
    await expect(
      submitLeave(ctxOf(esha, "employee"), {
        leaveType: "CL",
        startDate: addDays(today, -40),
        endDate: addDays(today, -40),
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  test("manager approves via the emailed link; the link works once and the reject link dies", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "CL",
      startDate: day(7),
      endDate: day(8),
      reason: "Family visit",
    });
    expect(r).toMatchObject({ status: "pending", days: 2, via: "manager" });
    expect(
      sql(`select current_approver_id from leave_requests where id='${r.id}'`),
    ).toBe(manager.employee);
    const links = latestLinks(manager.employee);
    const ok = await performAction(links.approve, { choice: "approve" });
    expect(ok).toMatchObject({
      ok: true,
      outcome: "approved",
      employeeFirstName: "Fixture",
    });
    expect(balance(esha.employee, "CL")).toBe(7);
    expect(
      count(
        `select count(*) from attendance where employee_id='${esha.employee}' and date between '${day(7)}' and '${day(8)}' and status='leave'`,
      ),
    ).toBe(2);
    expect(
      sql(`select decided_by from leave_requests where id='${r.id}'`),
    ).toBe(manager.employee);
    expect(
      await performAction(links.approve, { choice: "approve" }),
    ).toMatchObject({ ok: false, code: "USED" });
    expect(await verifyToken(links.reject)).toEqual({
      ok: false,
      reason: "revoked",
    });
    expect(
      count(
        `select count(*) from notifications where recipient_employee_id='${esha.employee}' and subject='Your leave was approved'`,
      ),
    ).toBe(1);
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and entity_id='${r.id}' and action='leave_approved' and actor_id='${manager.employee}'`,
      ),
    ).toBe(1);
  });

  test("two concurrent clicks on the same approve link: exactly one decision", async () => {
    const r = await submitLeave(ctxOf(teammate, "employee"), {
      leaveType: "SL",
      startDate: day(9),
      endDate: day(9),
    });
    const { approve } = latestLinks(manager.employee);
    const results = await Promise.all([
      performAction(approve, { choice: "approve" }),
      performAction(approve, { choice: "approve" }),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(balance(teammate.employee, "SL")).toBe(9);
    expect(sql(`select status from leave_requests where id='${r.id}'`)).toBe(
      "approved",
    );
  });

  test("rejection needs a note; an approve link can reject instead", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(14),
      endDate: day(14),
    });
    const { approve } = latestLinks(manager.employee);
    expect(
      await performAction(approve, { choice: "reject", note: "no" }),
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" });
    await expect(
      decideLeave(ctxOf(manager, "manager"), r.id, {
        decision: "rejected",
        note: "",
      }),
    ).rejects.toBeTruthy();
    const direct = await manager.client.rpc("decide_leave", {
      p_request: r.id,
      p_decision: "rejected",
      p_note: "  ",
    });
    expect(direct.error?.code).toBe("22023");
    expect(
      await performAction(approve, {
        choice: "reject",
        note: "Stock count that day",
      }),
    ).toMatchObject({ ok: true, outcome: "rejected" });
    expect(
      sql(
        `select status||'/'||decision_note from leave_requests where id='${r.id}'`,
      ),
    ).toBe("rejected/Stock count that day");
  });

  test("insufficient balance blocks approval, except loss of pay", async () => {
    sql(
      `update leave_balances set balance=0 from leave_types t where t.id=leave_type_id and t.code='CL' and employee_id='${teammate.employee}'`,
    );
    const r = await submitLeave(ctxOf(teammate, "employee"), {
      leaveType: "CL",
      startDate: day(15),
      endDate: day(15),
    });
    expect(r.status).toBe("pending"); // the default rule needs balance
    await expect(
      decideLeave(ctxOf(manager, "manager"), r.id, { decision: "approved" }),
    ).rejects.toMatchObject({
      status: 409,
      message: "Insufficient leave balance",
    });
    expect(sql(`select status from leave_requests where id='${r.id}'`)).toBe(
      "pending",
    );
    expect(
      count(
        `select count(*) from attendance where employee_id='${teammate.employee}' and date='${day(15)}'`,
      ),
    ).toBe(0);
    await cancelLeave(ctxOf(teammate, "employee"), r.id);

    const lop = await submitLeave(ctxOf(teammate, "employee"), {
      leaveType: "LOP",
      startDate: day(16),
      endDate: day(17),
    });
    await decideLeave(ctxOf(manager, "manager"), lop.id, {
      decision: "approved",
    });
    expect(sql(`select status from leave_requests where id='${lop.id}'`)).toBe(
      "approved",
    );
    expect(
      count(
        `select count(*) from attendance where employee_id='${teammate.employee}' and date between '${day(16)}' and '${day(17)}'`,
      ),
    ).toBe(2);
  });

  test("team threshold: with a teammate already away, one-day CL is not auto-approved", async () => {
    // Team of 2 (Esha + teammate); teammate is on approved leave day(16) → 50% ≥ 30%.
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "CL",
      startDate: day(16),
      endDate: day(16),
    });
    expect(r.status).toBe("pending");
    await cancelLeave(ctxOf(esha, "employee"), r.id);
  });

  test("only the requester cancels, and only before a decision; cancelling revokes the links", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(21),
      endDate: day(21),
    });
    const links = latestLinks(manager.employee);
    await expect(
      cancelLeave(ctxOf(manager, "manager"), r.id),
    ).rejects.toMatchObject({ status: 403 });
    await cancelLeave(ctxOf(esha, "employee"), r.id);
    expect(await verifyToken(links.approve)).toEqual({
      ok: false,
      reason: "revoked",
    });
    await expect(
      cancelLeave(ctxOf(esha, "employee"), r.id),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      decideLeave(ctxOf(manager, "manager"), r.id, { decision: "approved" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  test("a requester can never decide their own request, even with bad data", async () => {
    // Bad data: Esha recorded as her own manager → routes to HR instead.
    sql(
      `update employees set manager_id='${esha.employee}' where id='${esha.employee}'`,
    );
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(22),
      endDate: day(22),
    });
    expect(r).toMatchObject({ status: "pending", via: "hr" });
    // Worse data: the request held by Esha herself.
    sql(
      `update leave_requests set current_approver_id='${esha.employee}' where id='${r.id}'`,
    );
    const self = await esha.client.rpc("decide_leave", {
      p_request: r.id,
      p_decision: "approved",
      p_note: null as unknown as string,
    });
    expect(self.error?.code).toBe("42501");
    const viaLink = await service.rpc("decide_leave_as", {
      p_request: r.id,
      p_decision: "approved",
      p_note: null as unknown as string,
      p_actor: esha.employee,
    });
    expect(viaLink.error?.code).toBe("42501");
    // A manager who is not the approver cannot decide either; HR can.
    await expect(
      decideLeave(ctxOf(senior, "manager"), r.id, { decision: "approved" }),
    ).rejects.toMatchObject({ status: 403 });
    await decideLeave(ctxOf(hr, "hr"), r.id, {
      decision: "rejected",
      note: "Fixture cleanup",
    });
    sql(
      `update employees set manager_id='${manager.employee}' where id='${esha.employee}'`,
    );
  });
});

describe("escalation job (APR-5)", () => {
  test("reminds once at 24 h, with no links", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(23),
      endDate: day(23),
    });
    sql(
      `update leave_requests set assigned_at = now() - interval '25 hours' where id='${r.id}'`,
    );
    const first = await runEscalations({ orgId: org, scale: 1 });
    const second = await runEscalations({ orgId: org, scale: 1 });
    expect([first.reminded, second.reminded]).toEqual([1, 0]);
    const reminder = sql(
      `select body from notifications where recipient_employee_id='${manager.employee}' and subject like 'Reminder:%' order by sent_at desc limit 1`,
    );
    expect(reminder).toContain("still waiting");
    expect(reminder).not.toMatch(/\/a\//);
    expect(
      count(
        `select count(*) from audit_log where entity_id='${r.id}' and action='leave_reminded'`,
      ),
    ).toBe(1);
    await cancelLeave(ctxOf(esha, "employee"), r.id);
  });

  test("escalates at 48 h: old links die, new approver gets new links; two concurrent runs escalate once", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(24),
      endDate: day(24),
    });
    const old = latestLinks(manager.employee);
    sql(
      `update leave_requests set assigned_at = now() - interval '49 hours' where id='${r.id}'`,
    );
    const runs = await Promise.all([
      runEscalations({ orgId: org, scale: 1 }),
      runEscalations({ orgId: org, scale: 1 }),
    ]);
    expect(runs.reduce((n, s) => n + s.escalated, 0)).toBe(1);
    expect((await runEscalations({ orgId: org, scale: 1 })).escalated).toBe(0);
    expect(
      sql(
        `select status||'/'||escalation_level||'/'||current_approver_id from leave_requests where id='${r.id}'`,
      ),
    ).toBe(`escalated/1/${senior.employee}`);
    expect(
      await performAction(old.approve, { choice: "approve" }),
    ).toMatchObject({ ok: false, code: "REVOKED" });
    const fresh = latestLinks(senior.employee);
    expect(
      count(
        `select count(*) from notifications where recipient_employee_id='${senior.employee}' and subject like 'Escalated:%'`,
      ),
    ).toBe(1);
    expect(
      count(
        `select count(*) from notifications where recipient_employee_id='${esha.employee}' and subject='Your leave request was escalated'`,
      ),
    ).toBe(1);
    // The original manager can no longer decide through the signed-in UI either.
    await expect(
      decideLeave(ctxOf(manager, "manager"), r.id, { decision: "approved" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await performAction(fresh.approve, { choice: "approve" }),
    ).toMatchObject({ ok: true, outcome: "approved" });
    const { timeline, currentApproverName } = await getLeave(
      ctxOf(esha, "employee"),
      r.id,
    );
    expect(timeline.map((t) => t.action)).toEqual([
      "leave_submitted",
      "leave_assigned",
      "leave_escalated",
      "leave_approved",
    ]);
    expect(currentApproverName).toBeNull();
  });

  test("APPROVAL_SLA_SCALE 1440 escalates after 2 minutes", async () => {
    const r = await submitLeave(ctxOf(teammate, "employee"), {
      leaveType: "SL",
      startDate: day(25),
      endDate: day(25),
    });
    sql(
      `update leave_requests set assigned_at = now() - interval '61 seconds' where id='${r.id}'`,
    );
    expect(await runEscalations({ orgId: org, scale: 1440 })).toMatchObject({
      reminded: 1,
      escalated: 0,
    });
    sql(
      `update leave_requests set assigned_at = now() - interval '121 seconds' where id='${r.id}'`,
    );
    expect(await runEscalations({ orgId: org, scale: 1440 })).toMatchObject({
      escalated: 1,
    });
  });
});

test("cron route rejects a missing secret", async () => {
  const { POST } = await import("@/app/api/cron/escalations/route");
  expect((await POST(new Request("http://t", { method: "POST" }))).status).toBe(
    401,
  );
});

describe("verification fixes", () => {
  const MALFORMED: unknown[] = [
    { action: "auto_approve", when: { maxDays: "abc" } },
    { action: "auto_approve", when: { leaveTypes: "CL" } },
    { action: "auto_approve", when: { requireBalance: "maybe" } },
    { action: "auto_approve", when: { maxDayz: 1 } },
    { action: "approve_all", when: {} },
    { action: "auto_approve" },
    "not even an object",
  ];
  const ctx: RuleContext = {
    leaveTypeCode: "CL",
    days: 1,
    balance: 5,
    teamSize: 4,
    teamOnLeaveThatDay: 0,
    noticeDays: 3,
  };
  const typeId = (code: string) =>
    sql(`select id from leave_types where org_id='${org}' and code='${code}'`);

  test("no role can write leave_requests directly; only the functions can", async () => {
    const r = await submitLeave(ctxOf(esha, "employee"), {
      leaveType: "SL",
      startDate: day(30),
      endDate: day(30),
    });
    for (const who of [hr, manager, esha]) {
      const up = await who.client
        .from("leave_requests")
        .update({ status: "approved" })
        .eq("id", r.id)
        .select("id");
      expect(up.error?.code ?? `updated ${up.data?.length}`).toBe("42501");
      const del = await who.client
        .from("leave_requests")
        .delete()
        .eq("id", r.id)
        .select("id");
      expect(del.error?.code ?? `deleted ${del.data?.length}`).toBe("42501");
    }
    const asApproved = await hr.client.from("leave_requests").insert({
      org_id: org,
      employee_id: esha.employee,
      leave_type_id: typeId("CL"),
      start_date: day(31),
      end_date: day(31),
      days: 1,
      status: "approved",
    });
    expect(asApproved.error?.code).toBe("42501");
    const ownSubmitted = await esha.client.from("leave_requests").insert({
      org_id: org,
      employee_id: esha.employee,
      leave_type_id: typeId("CL"),
      start_date: day(32),
      end_date: day(32),
      days: 1,
      status: "submitted",
    });
    expect(ownSubmitted.error?.code).toBe("42501");
    expect(sql(`select status from leave_requests where id='${r.id}'`)).toBe(
      "pending",
    );
    await cancelLeave(ctxOf(esha, "employee"), r.id);
  });

  test("the transition guard stops even privileged writes outside the spec table", () => {
    const rejected = sql(
      `select id from leave_requests where org_id='${org}' and status='rejected' limit 1`,
    );
    const approved = sql(
      `select id from leave_requests where org_id='${org}' and status='approved' limit 1`,
    );
    for (const [id, to] of [
      [rejected, "pending"],
      [approved, "pending"],
      [approved, "cancelled"],
      [rejected, "approved"],
    ] as const)
      expect(
        () => sql(`update leave_requests set status='${to}' where id='${id}'`),
        `${id} -> ${to}`,
      ).toThrow(/cannot move from/);
    expect(() =>
      sql(`insert into leave_requests(org_id,employee_id,leave_type_id,start_date,end_date,days,status)
           values ('${org}','${esha.employee}','${typeId("CL")}','${day(33)}','${day(33)}',1,'approved')`),
    ).toThrow(/must start as submitted/);
  });

  test("malformed rules are refused on save, by the API and by direct writes", async () => {
    for (const rule of MALFORMED) {
      await expect(
        createPolicy(ctxOf(hr, "hr"), {
          name: "Broken rule",
          priority: 0,
          rule,
        }),
      ).rejects.toMatchObject({ status: 422 });
      const direct = await hr.client.from("policy_rules").insert({
        org_id: org,
        name: "Broken rule",
        priority: 0,
        rule: rule as never,
      });
      expect(direct.error?.code, JSON.stringify(rule)).toBe("23514");
    }
  });

  test("SQL and TypeScript both ignore malformed rules instead of failing", async () => {
    for (const rule of MALFORMED) {
      const { data, error } = await service.rpc("leave_rule_matches", {
        rule: rule as never,
        ctx,
      });
      expect(error, JSON.stringify(rule)).toBeNull();
      expect(data).toBe(false);
      expect(
        evaluateRules(
          [{ id: "x", name: "x", priority: 0, active: true, rule }],
          ctx,
        ),
      ).toBeNull();
    }
  });

  test("a malformed rule stored before the constraint existed cannot crash submissions", async () => {
    // Simulates a legacy row: the constraint is NOT VALID, so older rows may exist.
    sql(`begin;
      alter table policy_rules drop constraint policy_rules_rule_valid;
      insert into policy_rules(org_id,name,priority,rule) values ('${org}','Legacy broken',0,'{"action":"auto_approve","when":{"maxDays":"abc"}}');
      alter table policy_rules add constraint policy_rules_rule_valid check (public.policy_rule_valid(rule)) not valid;
      commit;`);
    try {
      const r = await submitLeave(ctxOf(esha, "employee"), {
        leaveType: "SL",
        startDate: day(35),
        endDate: day(35),
      });
      expect(r.status).toBe("pending");
      await cancelLeave(ctxOf(esha, "employee"), r.id);
    } finally {
      sql(
        `delete from policy_rules where org_id='${org}' and name='Legacy broken'`,
      );
    }
  });
});
