import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import {
  completePayrollCheck,
  readPayrollExportRows,
  readPayrollSalaryHistory,
} from "@/lib/audit";
import {
  decryptExportRow,
  decryptGross,
  signCheck,
  verifyCheck,
} from "@/lib/crypto/payroll";
import type { EmployeeContext } from "@/lib/employees/service";
import { guardSubjectAccess } from "@/lib/auth/guard";
import { AppError } from "@/lib/http";
import { ALL_CHECKS, CHECK_LABELS } from "./checks";
import { toCsv } from "./csv";
import { dayCounts } from "./days";
import { periodEnd, toPeriod } from "./period";
import type {
  AttendanceRow,
  EmployeeInput,
  Flag,
  LeaveRow,
  PayrollData,
  SalaryRow,
} from "./types";

/** Payroll INPUT validation and export only (AGENTS.md rule 13, ADR-004). */
export type PayrollContext = EmployeeContext;

const OPERATORS = ["payroll", "hr", "admin"] as const;
const isOperator = (ctx: PayrollContext) =>
  (OPERATORS as readonly string[]).includes(ctx.role);
const requireOperator = (ctx: PayrollContext) => {
  if (!isOperator(ctx)) throw new AppError("FORBIDDEN", "Access denied", 403);
};

function fromDb(error: PostgrestError | null, what: string): void {
  if (!error) return;
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", `${what} not found`, 404);
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  if (error.code === "22023")
    throw new AppError("VALIDATION_FAILED", error.message, 422);
  throw new AppError("INTERNAL", `${what} failed`, 500);
}

const once = <T>(f: () => Promise<T>) => {
  let p: Promise<T> | null = null;
  return () => (p ??= f());
};

/** Database-backed PayrollData for one period, using the signed-in user's client (RLS applies). */
export function payrollData(ctx: PayrollContext, period: string): PayrollData {
  const end = periodEnd(period);
  return {
    employees: once(async () => {
      const { data, error } = await ctx.supabase.rpc("payroll_check_inputs", {
        p_period: period,
      });
      fromDb(error, "Employees");
      return (data ?? []).map((e): EmployeeInput => ({
        id: e.employee_id,
        fullName: e.full_name,
        employeeCode: e.employee_code,
        status: e.status,
        dateOfJoining: e.date_of_joining,
        dateOfExit: e.date_of_exit,
        hasBank: e.has_bank,
        hasIfsc: e.has_ifsc,
        hasPan: e.has_pan,
        bankAccountHash: e.bank_account_hash,
        bankVerifiedAt: e.bank_verified_at,
      }));
    }),
    attendance: once(async () => {
      const { data, error } = await ctx.supabase
        .from("attendance")
        .select("employee_id,date,status")
        .eq("org_id", ctx.orgId)
        .gte("date", period)
        .lte("date", end)
        .range(0, 99_999);
      fromDb(error, "Attendance");
      return (data ?? []).map((a): AttendanceRow => ({
        employeeId: a.employee_id,
        date: a.date,
        status: a.status,
      }));
    }),
    approvedLeave: once(async () => {
      const [leave, types] = await Promise.all([
        ctx.supabase
          .from("leave_requests")
          .select("employee_id,leave_type_id,start_date,end_date,status")
          .eq("org_id", ctx.orgId)
          .in("status", ["approved", "auto_approved"])
          .lte("start_date", end)
          .gte("end_date", period)
          .range(0, 99_999),
        ctx.supabase
          .from("leave_types")
          .select("id,code")
          .eq("org_id", ctx.orgId),
      ]);
      fromDb(leave.error ?? types.error, "Leave");
      return (leave.data ?? []).map((l): LeaveRow => ({
        employeeId: l.employee_id,
        startDate: l.start_date,
        endDate: l.end_date,
        status: l.status,
        code: types.data?.find((t) => t.id === l.leave_type_id)?.code ?? "",
      }));
    }),
    holidays: once(async () => {
      const { data, error } = await ctx.supabase
        .from("holidays")
        .select("date")
        .eq("org_id", ctx.orgId);
      fromDb(error, "Holidays");
      return (data ?? []).map((h) => h.date);
    }),
    salaryHistory: once(async () => {
      const data = await readPayrollSalaryHistory(ctx.supabase, period);
      return data.map((s): SalaryRow => ({
        employeeId: s.employee_id,
        effectiveFrom: s.effective_from,
        approvedBy: s.approved_by,
        grossEnc: s.gross_enc,
      }));
    }),
  };
}

export interface CheckStats {
  employees: number;
  clean: number;
  critical: number;
  warning: number;
  /** Critical problems, counting a shared bank account once however many people it flags. */
  critical_issues: number;
  by_code: Record<string, number>;
}

export function summarize(
  employeeCount: number,
  flags: readonly Flag[],
): CheckStats {
  const flagged = new Set(flags.map((f) => f.employeeId));
  const by_code: Record<string, number> = {};
  for (const f of flags) by_code[f.code] = (by_code[f.code] ?? 0) + 1;
  const critical = flags.filter((f) => f.severity === "critical");
  return {
    employees: employeeCount,
    clean: Math.max(0, employeeCount - flagged.size),
    critical: critical.length,
    warning: flags.length - critical.length,
    critical_issues: new Set(critical.map((f) => f.issueKey)).size,
    by_code,
  };
}

/** PAY-1: run every check for a month. Each run is a new check; history is kept. */
export async function runCheck(
  ctx: PayrollContext,
  periodInput: string,
  now = new Date(),
) {
  requireOperator(ctx);
  let period: string;
  try {
    period = toPeriod(periodInput);
  } catch {
    throw new AppError(
      "VALIDATION_FAILED",
      "Period must look like YYYY-MM",
      422,
    );
  }
  const created = await ctx.supabase
    .from("payroll_checks")
    .insert({
      org_id: ctx.orgId,
      period,
      status: "running",
      created_by: ctx.employeeId,
    })
    .select("id")
    .single();
  fromDb(created.error, "Payroll check");
  if (!created.data)
    throw new AppError("INTERNAL", "Payroll check failed", 500);
  const checkId = created.data.id;

  const db = payrollData(ctx, period);
  const results = await Promise.all(
    ALL_CHECKS.map((c) =>
      c.run({ period, orgId: ctx.orgId, db, decryptGross, now }),
    ),
  );
  const flags = results.flat();
  for (let i = 0; i < flags.length; i += 500) {
    const { error } = await ctx.supabase.from("payroll_flags").insert(
      flags.slice(i, i + 500).map((f) => ({
        org_id: ctx.orgId,
        check_id: checkId,
        employee_id: f.employeeId,
        code: f.code,
        severity: f.severity,
        message: f.message,
        fix_url: f.fixUrl,
        issue_key: f.issueKey,
      })),
    );
    fromDb(error, "Payroll flags");
  }
  const stats = summarize((await db.employees()).length, flags);
  const signature = signCheck({
    checkId,
    orgId: ctx.orgId,
    period,
    createdBy: ctx.employeeId,
    flagCount: flags.length,
  });
  // Browser sessions cannot update checks (0016): the server completes it and audit-logs the run.
  await completePayrollCheck(ctx.supabase, checkId, { ...stats }, signature);
  return { id: checkId, period, stats };
}

export async function listChecks(ctx: PayrollContext, limit = 50) {
  requireOperator(ctx);
  const { data, error } = await ctx.supabase
    .from("payroll_checks")
    .select("id,period,status,stats,created_at,created_by")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(limit);
  fromDb(error, "Payroll checks");
  return (data ?? []).map((c) => ({
    ...c,
    stats: c.stats as unknown as CheckStats | null,
  }));
}

async function loadCheck(ctx: PayrollContext, checkId: string) {
  const id = z.uuid().parse(checkId);
  const { data, error } = await ctx.supabase
    .from("payroll_checks")
    .select("id,period,status,stats,signature,created_by,created_at")
    .eq("org_id", ctx.orgId)
    .eq("id", id)
    .maybeSingle();
  fromDb(error, "Payroll check");
  if (!data) throw new AppError("NOT_FOUND", "Payroll check not found", 404);
  return data;
}

/** PAY-4: export is allowed only for a verified, finished check with no unresolved critical flags. */
export async function canExport(ctx: PayrollContext, checkId: string) {
  requireOperator(ctx);
  const check = await loadCheck(ctx, checkId);
  const { data, error } = await ctx.supabase
    .from("payroll_flags")
    .select("id,severity,resolved,issue_key")
    .eq("check_id", check.id)
    .range(0, 99_999);
  fromDb(error, "Payroll flags");
  const flags = data ?? [];
  const verified =
    check.status === "done" &&
    !!check.created_by &&
    verifyCheck(
      {
        checkId: check.id,
        orgId: ctx.orgId,
        period: check.period,
        createdBy: check.created_by,
        flagCount: flags.length,
      },
      check.signature,
    );
  const open = flags.filter((f) => f.severity === "critical" && !f.resolved);
  const blockers = open.length;
  // Issues count a shared bank account once, as the check page and stats do.
  const blockingIssues = new Set(open.map((f) => f.issue_key ?? f.id)).size;
  return { ok: verified && blockers === 0, verified, blockers, blockingIssues };
}

export async function getCheck(ctx: PayrollContext, checkId: string) {
  requireOperator(ctx);
  const check = await loadCheck(ctx, checkId);
  const [flags, exports, gate] = await Promise.all([
    ctx.supabase
      .from("payroll_flags")
      .select(
        "id,employee_id,code,severity,message,fix_url,resolved,override_reason,overridden_by,issue_key",
      )
      .eq("check_id", check.id)
      .order("severity")
      .order("code")
      .range(0, 99_999),
    ctx.supabase
      .from("payroll_exports")
      .select("id,format,row_count,created_at")
      .eq("check_id", check.id)
      .order("created_at", { ascending: false }),
    canExport(ctx, check.id),
  ]);
  fromDb(flags.error ?? exports.error, "Payroll check");
  const ids = [
    ...new Set(
      (flags.data ?? [])
        .flatMap((f) => [f.employee_id, f.overridden_by])
        .filter((x): x is string => !!x),
    ),
  ];
  const people = ids.length
    ? await ctx.supabase
        .from("employees")
        .select("id,full_name,employee_code")
        .in("id", ids)
    : {
        data: [] as {
          id: string;
          full_name: string;
          employee_code: string | null;
        }[],
      };
  const person = (id: string | null) => people.data?.find((p) => p.id === id);
  return {
    check: { ...check, stats: check.stats as unknown as CheckStats | null },
    gate,
    exports: exports.data ?? [],
    flags: (flags.data ?? []).map((f) => ({
      ...f,
      label: CHECK_LABELS[f.code] ?? f.code,
      employeeName: person(f.employee_id)?.full_name ?? "Unknown",
      employeeCode: person(f.employee_id)?.employee_code ?? null,
      overriddenByName: person(f.overridden_by)?.full_name ?? null,
    })),
  };
}

export const OverrideSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(15, "Give a reason of at least 15 characters")
    .max(1000),
});

/** PAY-4: HR/admin override one flag with a written, audit-logged reason. */
export async function overrideFlag(
  ctx: PayrollContext,
  flagId: string,
  input: unknown,
) {
  if (ctx.role !== "hr" && ctx.role !== "admin")
    throw new AppError("FORBIDDEN", "Only HR can override payroll flags", 403);
  const { reason } = OverrideSchema.parse(input);
  const { error } = await ctx.supabase.rpc("override_payroll_flag", {
    p_flag: z.uuid().parse(flagId),
    p_reason: reason,
  });
  fromDb(error, "Payroll flag");
  return { id: flagId, resolved: true };
}

export type ExportFormat = "generic" | "tally";

const GENERIC_HEADER = [
  "employee_code",
  "full_name",
  "department",
  "date_of_joining",
  "date_of_exit",
  "working_days",
  "present_days",
  "paid_leave_days",
  "lop_days",
  "monthly_gross",
  "bank_account",
  "ifsc",
  "pan",
];
const TALLY_HEADER = [
  "Employee Name",
  "Employee Code",
  "Department",
  "Attendance Days",
  "LOP Days",
  "Gross",
  "Bank A/c No",
  "IFSC",
];

/**
 * PAY-5: CSV of payroll inputs. Blocked (409) while the check is unverified or has unresolved
 * critical flags; the database enforces the same gate and logs one access_log 'export' row per
 * employee. Decryption happens here on the server only.
 */
export async function exportCsv(
  ctx: PayrollContext,
  checkId: string,
  format: ExportFormat,
) {
  // PRV-3: a bulk export of bank, PAN and salary needs reveal rights on every employee.
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: null,
    field: "payroll_export",
    need: "export",
  });
  requireOperator(ctx);
  const gate = await canExport(ctx, checkId);
  if (!gate.verified)
    throw new AppError(
      "CONFLICT",
      "This check could not be verified. Run the pre-payroll check again.",
      409,
    );
  if (gate.blockers > 0)
    throw new AppError(
      "CONFLICT",
      `${gate.blockingIssues} critical issue${gate.blockingIssues === 1 ? " blocks" : "s block"} export. Fix or override them first.`,
      409,
    );
  const check = await loadCheck(ctx, checkId);
  const rows = await readPayrollExportRows(ctx.supabase, check.id, format);
  const db = payrollData(ctx, check.period);
  const [attendance, leave, holidays] = await Promise.all([
    db.attendance(),
    db.approvedLeave(),
    db.holidays(),
  ]);
  const lines = rows.map((r) => {
    const days = dayCounts({
      period: check.period,
      holidays,
      attendance: attendance.filter((a) => a.employeeId === r.employee_id),
      leave: leave.filter((l) => l.employeeId === r.employee_id),
      dateOfJoining: r.date_of_joining,
      dateOfExit: r.date_of_exit,
    });
    const secret = decryptExportRow(r);
    return format === "generic"
      ? [
          r.employee_code,
          r.full_name,
          r.department,
          r.date_of_joining,
          r.date_of_exit,
          days.workingDays,
          days.presentDays,
          days.paidLeaveDays,
          days.lopDays,
          secret.gross,
          secret.bankAccount,
          r.ifsc,
          secret.pan,
        ]
      : [
          r.full_name,
          r.employee_code,
          r.department,
          days.presentDays + days.paidLeaveDays,
          days.lopDays,
          secret.gross,
          secret.bankAccount,
          r.ifsc,
        ];
  });
  const csv = toCsv([
    format === "generic" ? GENERIC_HEADER : TALLY_HEADER,
    ...lines,
  ]);
  return {
    filename: `payroll-inputs-${check.period.slice(0, 7)}-${format}.csv`,
    csv,
    rowCount: rows.length,
  };
}
