import "server-only";
import { istToday } from "@/lib/approvals/dates";
import { medianApprovalMinutes } from "@/lib/approvals/metrics";
import {
  leaveFormData,
  myPendingApprovals,
  onLeaveThisWeek,
} from "@/lib/approvals/service";
import {
  getFreshnessSummary,
  type EmployeeContext,
} from "@/lib/employees/service";
import { AppError } from "@/lib/http";
import { canExport, listChecks } from "@/lib/payroll/service";
import { monthRange } from "@/lib/reports/periods";

/**
 * DSH-1..3: role-specific dashboard data, read with the caller's session (RLS applies).
 * Every count is null-safe so tiles can show an empty state.
 */

type Count = { count: number | null; error: { message: string } | null };
function n(r: Count, what: string): number {
  if (r.error) throw new AppError("INTERNAL", `${what} failed`, 500);
  return r.count ?? 0;
}

const nextMonth = (today: string) => monthRange(today, 1)[0].slice(0, 7);

async function lastCheck(ctx: EmployeeContext) {
  const [check] = await listChecks(ctx, 1);
  if (!check) return null;
  const gate = check.status === "done" ? await canExport(ctx, check.id) : null;
  return {
    id: check.id,
    period: check.period.slice(0, 7),
    status: check.status,
    critical: check.stats?.critical ?? 0,
    criticalIssues: check.stats?.critical_issues ?? 0,
    warning: check.stats?.warning ?? 0,
    openIssues: gate?.blockingIssues ?? 0,
    ready: !!gate?.ok,
  };
}

export async function staffDashboard(ctx: EmployeeContext) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const db = ctx.supabase;
  const [headcount, pending, review, denied, freshness, approvals, payroll] =
    await Promise.all([
      db
        .from("employees")
        .select("id", { count: "exact", head: true })
        .eq("org_id", ctx.orgId)
        .eq("status", "active"),
      db
        .from("leave_requests")
        .select("id", { count: "exact", head: true })
        .eq("org_id", ctx.orgId)
        .in("status", ["pending", "escalated"]),
      db
        .from("review_items")
        .select("id", { count: "exact", head: true })
        .eq("org_id", ctx.orgId)
        .eq("status", "open"),
      db
        .from("access_log")
        .select("id", { count: "exact", head: true })
        .eq("org_id", ctx.orgId)
        .eq("action", "denied")
        .gte("created_at", since),
      getFreshnessSummary(ctx, 1),
      medianApprovalMinutes(db, ctx.orgId, 30),
      lastCheck(ctx),
    ]);
  return {
    kind: "staff" as const,
    headcount: n(headcount, "Headcount"),
    pendingApprovals: n(pending, "Pending approvals"),
    openReview: n(review, "Review queue"),
    deniedLast30: n(denied, "Denied attempts"),
    freshnessScore: freshness.orgScore,
    medianApprovalMinutes: approvals.medianMinutes,
    autoApprovedPct: approvals.autoApprovedPct,
    decidedLast30: approvals.decided,
    payroll,
  };
}

export async function managerDashboard(ctx: EmployeeContext) {
  const [pending, away] = await Promise.all([
    myPendingApprovals(ctx),
    onLeaveThisWeek(ctx),
  ]);
  return { kind: "manager" as const, pending, away };
}

export async function employeeDashboard(ctx: EmployeeContext) {
  const year = Number(istToday().slice(0, 4));
  const [form, pending, nudges] = await Promise.all([
    leaveFormData(ctx),
    ctx.supabase
      .from("leave_requests")
      .select("id,start_date,end_date,days,status")
      .eq("employee_id", ctx.employeeId)
      .in("status", ["pending", "escalated"])
      .order("start_date"),
    ctx.supabase
      .from("nudges")
      .select("id,field_name,sent_at")
      .eq("employee_id", ctx.employeeId)
      .eq("status", "sent")
      .order("sent_at", { ascending: false }),
  ]);
  if (pending.error || nudges.error)
    throw new AppError("INTERNAL", "Dashboard failed", 500);
  return {
    kind: "employee" as const,
    balances: form.balances
      .filter((b) => b.year === year)
      .map((b) => ({
        code: b.code,
        name: form.types.find((t) => t.code === b.code)?.name ?? b.code,
        balance: b.balance,
      })),
    pending: pending.data ?? [],
    nudges: nudges.data ?? [],
  };
}

export async function payrollDashboard(ctx: EmployeeContext) {
  const check = await lastCheck(ctx);
  const today = istToday();
  // The next period to check: the month after the last check, or this month if none yet.
  const next = check ? nextMonth(`${check.period}-01`) : today.slice(0, 7);
  return { kind: "payroll" as const, check, nextPeriod: next };
}

/** GET /api/dashboard: the caller's widgets. Employees and managers also get their own leave view. */
export async function getDashboard(ctx: EmployeeContext) {
  switch (ctx.role) {
    case "hr":
    case "admin":
      return staffDashboard(ctx);
    case "manager":
      return {
        ...(await managerDashboard(ctx)),
        self: await employeeDashboard(ctx),
      };
    case "payroll":
      return {
        ...(await payrollDashboard(ctx)),
        self: await employeeDashboard(ctx),
      };
    case "employee":
      return employeeDashboard(ctx);
  }
}
