import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import {
  formatLeaveDates,
  notifyRequester,
  sendApprovalLinks,
} from "@/lib/actions/leave";
import type { EmployeeContext } from "@/lib/employees/service";
import { AppError } from "@/lib/http";
import { addDays, istToday, weekday } from "./dates";
import { PolicyRuleSchema, describeRuleErrors } from "./rules";
import type { LeaveStatus } from "./state-machine";

export type ApprovalContext = EmployeeContext;

function fromDb(error: PostgrestError | null, what: string): void {
  if (!error) return;
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", error.message || "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", `${what} not found`, 404);
  // Messages raised by our own functions are written for people and contain no personal data.
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  if (error.code === "22023")
    throw new AppError("VALIDATION_FAILED", error.message, 422);
  if (error.code === "23514")
    throw new AppError("VALIDATION_FAILED", `${what}: invalid value`, 422);
  throw new AppError("INTERNAL", `${what} failed`, 500);
}

const isoDate = z.iso.date();

// ---------- submit / decide / cancel ----------

export const SubmitSchema = z
  .object({
    leaveType: z.enum(["CL", "SL", "EL", "LOP"]),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });

/**
 * APR-1..APR-4. The database validates, counts working days, evaluates rules and routes; then, for a
 * pending request, the approver gets single-use approve and reject links.
 */
export async function submitLeave(ctx: ApprovalContext, input: unknown) {
  const v = SubmitSchema.parse(input);
  const { data, error } = await ctx.supabase.rpc("submit_leave", {
    p_type_code: v.leaveType,
    p_start: v.startDate,
    p_end: v.endDate,
    p_reason: (v.reason ?? null) as string,
  });
  fromDb(error, "Leave request");
  const result = z
    .object({
      id: z.uuid(),
      status: z.enum(["auto_approved", "pending"]),
      days: z.number(),
      via: z.string().optional(),
    })
    .parse(data);
  if (result.status === "pending") await sendApprovalLinks(result.id, "new");
  return result;
}

export const DecideSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.decision === "approved" || (v.note ?? "").length >= 5, {
    message: "Give a reason of at least 5 characters",
    path: ["note"],
  });

/** APR-6 from the signed-in UI: current approver or hr/admin; never the requester. One transaction. */
export async function decideLeave(
  ctx: ApprovalContext,
  id: string,
  input: unknown,
) {
  const requestId = z.uuid().parse(id);
  const v = DecideSchema.parse(input);
  const { data, error } = await ctx.supabase.rpc("decide_leave", {
    p_request: requestId,
    p_decision: v.decision,
    p_note: (v.note ?? null) as string,
  });
  fromDb(error, "Leave request");
  await notifyRequester(requestId, (l) => ({
    subject: `Your leave was ${v.decision}`,
    body:
      v.decision === "approved"
        ? `Your ${l.leaveType} (${formatLeaveDates(l.startDate, l.endDate)}) was approved.`
        : `Your ${l.leaveType} (${formatLeaveDates(l.startDate, l.endDate)}) was rejected. Reason: ${v.note}`,
  }));
  return { id: requestId, status: data as LeaveStatus };
}

export async function cancelLeave(ctx: ApprovalContext, id: string) {
  const requestId = z.uuid().parse(id);
  const { error } = await ctx.supabase.rpc("cancel_leave", {
    p_request: requestId,
  });
  fromDb(error, "Leave request");
  return { id: requestId, status: "cancelled" as const };
}

// ---------- reads ----------

const REQUEST_COLUMNS =
  "id,employee_id,leave_type_id,start_date,end_date,days,reason,status,current_approver_id,escalation_level,decided_by,decided_at,decision_note,auto_rule_id,created_at";

export async function listLeave(
  ctx: ApprovalContext,
  scope: "mine" | "team" | "all" = "mine",
) {
  if (scope === "all" && !["hr", "admin", "payroll"].includes(ctx.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (scope === "team" && ctx.role === "employee")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  let q = ctx.supabase
    .from("leave_requests")
    .select(REQUEST_COLUMNS)
    .eq("org_id", ctx.orgId)
    .order("start_date", { ascending: false })
    .limit(200);
  if (scope === "mine") q = q.eq("employee_id", ctx.employeeId);
  if (scope === "team") q = q.neq("employee_id", ctx.employeeId);
  const { data, error } = await q;
  fromDb(error, "Leave list");
  return decorate(ctx, data ?? []);
}

async function decorate<
  T extends { employee_id: string; leave_type_id: string },
>(ctx: ApprovalContext, rows: T[]) {
  const [types, people] = await Promise.all([
    ctx.supabase
      .from("leave_types")
      .select("id,code,name")
      .eq("org_id", ctx.orgId),
    rows.length
      ? ctx.supabase
          .from("employees")
          .select("id,full_name")
          .in("id", [...new Set(rows.map((r) => r.employee_id))])
      : Promise.resolve({
          data: [] as { id: string; full_name: string }[],
          error: null,
        }),
  ]);
  fromDb(types.error, "Leave types");
  return rows.map((r) => ({
    ...r,
    leaveType: types.data?.find((t) => t.id === r.leave_type_id)?.name ?? "",
    leaveCode: types.data?.find((t) => t.id === r.leave_type_id)?.code ?? "",
    employeeName:
      people.data?.find((p) => p.id === r.employee_id)?.full_name ?? null,
  }));
}

export interface TimelineEntry {
  action: string;
  at: string;
  actorName: string | null;
  approverName: string | null;
  detail: Record<string, unknown>;
}

/** APR-7: request plus its audit-log timeline. 404 when the caller can't see it. */
export async function getLeave(ctx: ApprovalContext, id: string) {
  const requestId = z.uuid().parse(id);
  const { data, error } = await ctx.supabase
    .from("leave_requests")
    .select(REQUEST_COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("id", requestId)
    .maybeSingle();
  fromDb(error, "Leave request");
  if (!data) throw new AppError("NOT_FOUND", "Leave request not found", 404);
  const [request] = await decorate(ctx, [data]);
  const timeline = await ctx.supabase.rpc("leave_timeline", {
    p_request: requestId,
  });
  fromDb(timeline.error, "Timeline");
  const holder = data.current_approver_id
    ? ((timeline.data ?? []).filter((t) => t.approver_name).at(-1)
        ?.approver_name ?? null)
    : null;
  return {
    request: request as NonNullable<typeof request>,
    currentApproverName: ["pending", "escalated"].includes(data.status)
      ? holder
      : null,
    timeline: (timeline.data ?? []).map((t): TimelineEntry => ({
      action: t.action,
      at: t.at,
      actorName: t.actor_name,
      approverName: t.approver_name,
      detail: (t.detail ?? {}) as Record<string, unknown>,
    })),
  };
}

export async function myPendingApprovals(ctx: ApprovalContext) {
  const { data, error } = await ctx.supabase.rpc("my_pending_approvals");
  fromDb(error, "Pending approvals");
  return data ?? [];
}

/** Monday–Sunday of the current IST week. */
export function currentWeek(today = istToday()) {
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  return { start: monday, end: addDays(monday, 6) };
}

/** Visible employees (other than the caller) on approved leave this week. */
export async function onLeaveThisWeek(ctx: ApprovalContext) {
  const { start, end } = currentWeek();
  const { data, error } = await ctx.supabase
    .from("leave_requests")
    .select(REQUEST_COLUMNS)
    .eq("org_id", ctx.orgId)
    .neq("employee_id", ctx.employeeId)
    .in("status", ["approved", "auto_approved"])
    .lte("start_date", end)
    .gte("end_date", start)
    .order("start_date");
  fromDb(error, "Leave this week");
  return { week: { start, end }, requests: await decorate(ctx, data ?? []) };
}

/** Types, own balances for the year and org holidays, for the request form's live counts. */
export async function leaveFormData(ctx: ApprovalContext) {
  const year = Number(istToday().slice(0, 4));
  const [types, balances, holidays] = await Promise.all([
    ctx.supabase
      .from("leave_types")
      .select("id,code,name")
      .eq("org_id", ctx.orgId)
      .order("code"),
    ctx.supabase
      .from("leave_balances")
      .select("leave_type_id,year,balance")
      .eq("employee_id", ctx.employeeId)
      .in("year", [year, year + 1]),
    ctx.supabase.from("holidays").select("date").eq("org_id", ctx.orgId),
  ]);
  fromDb(types.error ?? balances.error ?? holidays.error, "Leave form");
  return {
    types: (types.data ?? []).map((t) => ({
      code: t.code,
      name: t.name,
      id: t.id,
    })),
    balances: (balances.data ?? []).map((b) => ({
      code: types.data?.find((t) => t.id === b.leave_type_id)?.code ?? "",
      year: b.year,
      balance: Number(b.balance),
    })),
    holidays: (holidays.data ?? []).map((h) => h.date),
  };
}

// ---------- delegations ----------

export const DelegationSchema = z
  .object({ delegateId: z.uuid(), startDate: isoDate, endDate: isoDate })
  .refine((v) => v.endDate >= v.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });

export async function listDelegations(ctx: ApprovalContext) {
  const { data, error } = await ctx.supabase
    .from("delegations")
    .select("id,approver_id,delegate_id,start_date,end_date")
    .eq("org_id", ctx.orgId)
    .or(`approver_id.eq.${ctx.employeeId},delegate_id.eq.${ctx.employeeId}`)
    .order("start_date", { ascending: false });
  fromDb(error, "Delegations");
  const ids = [
    ...new Set((data ?? []).flatMap((d) => [d.approver_id, d.delegate_id])),
  ];
  const people = ids.length
    ? await ctx.supabase.from("employees").select("id,full_name").in("id", ids)
    : { data: [] as { id: string; full_name: string }[] };
  const name = (id: string) =>
    people.data?.find((p) => p.id === id)?.full_name ?? "A colleague";
  return (data ?? []).map((d) => ({
    ...d,
    approverName: name(d.approver_id),
    delegateName: name(d.delegate_id),
  }));
}

export async function createDelegation(ctx: ApprovalContext, input: unknown) {
  if (!["manager", "hr", "admin"].includes(ctx.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  const v = DelegationSchema.parse(input);
  const { data, error } = await ctx.supabase.rpc("create_delegation", {
    p_delegate: v.delegateId,
    p_start: v.startDate,
    p_end: v.endDate,
  });
  fromDb(error, "Delegation");
  return { id: data as string };
}

/** Colleagues the caller can choose as delegate: visible active employees other than themselves. */
export async function delegateCandidates(ctx: ApprovalContext) {
  const { data, error } = await ctx.supabase
    .from("employees")
    .select("id,full_name")
    .eq("org_id", ctx.orgId)
    .eq("status", "active")
    .neq("id", ctx.employeeId)
    .order("full_name");
  fromDb(error, "Colleagues");
  return data ?? [];
}

// ---------- policies (hr) ----------

export const PolicyInputSchema = z.object({
  name: z.string().trim().min(3).max(100),
  priority: z.coerce.number().int().min(0).max(1000),
  rule: z.unknown(),
});

export async function listPolicies(ctx: ApprovalContext) {
  const { data, error } = await ctx.supabase
    .from("policy_rules")
    .select("id,name,priority,rule,active,created_at")
    .eq("org_id", ctx.orgId)
    .order("priority")
    .order("created_at");
  fromDb(error, "Policies");
  return (data ?? []).map((p) => ({
    ...p,
    valid: PolicyRuleSchema.safeParse(p.rule).success,
  }));
}

export async function createPolicy(ctx: ApprovalContext, input: unknown) {
  if (!["hr", "admin"].includes(ctx.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  const v = PolicyInputSchema.parse(input);
  const problems = describeRuleErrors(v.rule);
  if (problems.length)
    throw new AppError("VALIDATION_FAILED", problems.join("; "), 422);
  const { data, error } = await ctx.supabase
    .from("policy_rules")
    .insert({
      org_id: ctx.orgId,
      name: v.name,
      priority: v.priority,
      rule: PolicyRuleSchema.parse(v.rule),
      active: true,
    })
    .select("id")
    .single();
  fromDb(error, "Policy");
  if (!data) throw new AppError("INTERNAL", "Policy failed", 500);
  return { id: data.id };
}

export async function setPolicyActive(
  ctx: ApprovalContext,
  id: string,
  active: boolean,
) {
  if (!["hr", "admin"].includes(ctx.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  const { data, error } = await ctx.supabase
    .from("policy_rules")
    .update({ active })
    .eq("org_id", ctx.orgId)
    .eq("id", z.uuid().parse(id))
    .select("id");
  fromDb(error, "Policy");
  if (!data?.length) throw new AppError("NOT_FOUND", "Policy not found", 404);
  return { id, active };
}

/** For payroll "Fix" links (/leave?employee=…): one employee's absences this month and their leave. */
export async function leaveFor(ctx: ApprovalContext, employeeId: string) {
  const id = z.uuid().parse(employeeId);
  if (ctx.role === "employee" && id !== ctx.employeeId)
    throw new AppError("NOT_FOUND", "Employee not found", 404);
  const person = await ctx.supabase
    .from("employees")
    .select("id,full_name")
    .eq("org_id", ctx.orgId)
    .eq("id", id)
    .maybeSingle();
  fromDb(person.error, "Employee");
  if (!person.data) throw new AppError("NOT_FOUND", "Employee not found", 404);
  const monthStart = `${istToday().slice(0, 7)}-01`;
  const [requests, absences] = await Promise.all([
    ctx.supabase
      .from("leave_requests")
      .select(REQUEST_COLUMNS)
      .eq("employee_id", id)
      .order("start_date", { ascending: false })
      .limit(50),
    ctx.supabase
      .from("attendance")
      .select("date,status")
      .eq("employee_id", id)
      .gte("date", monthStart)
      .in("status", ["absent"])
      .order("date"),
  ]);
  fromDb(requests.error ?? absences.error, "Leave");
  return {
    name: person.data.full_name,
    requests: await decorate(ctx, requests.data ?? []),
    absences: (absences.data ?? []).map((a) => a.date),
  };
}
