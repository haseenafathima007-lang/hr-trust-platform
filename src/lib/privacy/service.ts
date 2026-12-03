import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { guardSubjectAccess, type GuardSession } from "@/lib/auth/guard";
import { AppError } from "@/lib/http";
import { accessFieldLabel } from "./labels";
import { retentionDates, retentionFrom, type Retention } from "./retention";

function fromDb(error: PostgrestError | null, what: string): void {
  if (!error) return;
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", `${what} not found`, 404);
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  if (error.code === "22023" || error.code === "23514")
    throw new AppError("VALIDATION_FAILED", error.message, 422);
  throw new AppError("INTERNAL", `${what} failed`, 500);
}

// ---------- PRV-4: Who viewed my data ----------

export const ACCESS_FILTERS = ["all", "reveal", "export", "denied"] as const;
export type AccessFilter = (typeof ACCESS_FILTERS)[number];

export const AccessLogQuerySchema = z.object({
  filter: z.enum(ACCESS_FILTERS).default("all"),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export interface AccessEntry {
  id: number;
  when: string;
  actorName: string;
  actorRole: string | null;
  field: string;
  fieldName: string | null;
  action: "view" | "reveal" | "export" | "denied";
  reason: string | null;
}

export interface AccessSummary {
  views: number;
  reveals: number;
  exports: number;
  denied: number;
}

/**
 * The subject's access log, newest first: self, or hr/admin (SECURITY_MODEL §3 "Own access log").
 * Anyone else is refused by the guard, which logs the attempt.
 */
export async function getAccessLog(
  ctx: GuardSession,
  subjectId: string,
  input: z.input<typeof AccessLogQuerySchema> = {},
  now = new Date(),
): Promise<{
  entries: AccessEntry[];
  summary: AccessSummary;
  nextBefore: number | null;
}> {
  const subject = z.uuid().parse(subjectId);
  const q = AccessLogQuerySchema.parse(input);
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: subject,
    field: "access_log",
    need: "view",
  });
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const [rows, summary] = await Promise.all([
    ctx.supabase.rpc("subject_access_log", {
      p_subject: subject,
      p_filter: q.filter,
      p_limit: q.limit + 1,
      p_before: (q.before ?? null) as number,
    }),
    ctx.supabase.rpc("subject_access_summary", {
      p_subject: subject,
      p_since: since,
    }),
  ]);
  fromDb(rows.error ?? summary.error, "Access log");
  const data = rows.data ?? [];
  const page = data.slice(0, q.limit);
  const s = summary.data?.[0];
  return {
    entries: page.map((r) => ({
      id: r.id,
      when: r.created_at,
      // A null actor is a scheduled job or the system itself.
      actorName: r.actor_name ?? "System",
      actorRole: r.actor_role ?? null,
      field: accessFieldLabel(r.field_name),
      fieldName: r.field_name,
      action: r.action,
      reason: r.reason,
    })),
    summary: {
      views: Number(s?.views ?? 0),
      reveals: Number(s?.reveals ?? 0),
      exports: Number(s?.exports ?? 0),
      denied: Number(s?.denied ?? 0),
    },
    nextBefore:
      data.length > q.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

// ---------- organization retention ----------

export async function orgRetention(ctx: GuardSession): Promise<Retention> {
  const { data, error } = await ctx.supabase
    .from("organizations")
    .select("settings")
    .eq("id", ctx.orgId)
    .maybeSingle();
  fromDb(error, "Organization");
  return retentionFrom(data?.settings);
}

// ---------- PRV-5: offboarding ----------

const isoDate = z.iso.date();
export const OffboardSchema = z.object({
  exitDate: isoDate,
});

export interface OffboardingStatus {
  exitDate: string;
  anonymizeAfter: string | null;
  payrollRetainUntil: string | null;
  accessRevokedAt: string | null;
  anonymizedAt: string | null;
}

/**
 * POST /api/employees/:id/offboard (hr/admin): sets the exit date and schedules access revocation
 * (on the exit date) and anonymization (exit date + personal retention years). Payroll-linked
 * records are kept until exit date + payroll retention years.
 */
export async function scheduleOffboarding(
  ctx: GuardSession,
  employeeId: string,
  input: unknown,
) {
  const subject = z.uuid().parse(employeeId);
  const { exitDate } = OffboardSchema.parse(input);
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: subject,
    field: "offboarding",
    need: "write",
  });
  const retention = await orgRetention(ctx);
  const dates = retentionDates(exitDate, retention);
  const { error } = await ctx.supabase.rpc("offboard_employee", {
    p_employee: subject,
    p_exit: exitDate,
    p_anonymize_after: dates.anonymizeAfter,
    p_payroll_until: dates.payrollRetainUntil,
  });
  fromDb(error, "Employee");
  return {
    employeeId: subject,
    exitDate,
    anonymizeAfter: dates.anonymizeAfter,
    payrollRetainUntil: dates.payrollRetainUntil,
    retention,
  };
}

/** The offboarding row for one employee (hr/admin; RLS hides it from everyone else). */
export async function getOffboarding(
  ctx: GuardSession,
  employeeId: string,
): Promise<OffboardingStatus | null> {
  const { data, error } = await ctx.supabase
    .from("offboarding")
    .select(
      "exit_date,anonymize_after,payroll_retain_until,access_revoked_at,anonymized_at",
    )
    .eq("employee_id", employeeId)
    .maybeSingle();
  fromDb(error, "Offboarding");
  if (!data) return null;
  return {
    exitDate: data.exit_date,
    anonymizeAfter: data.anonymize_after,
    payrollRetainUntil: data.payroll_retain_until,
    accessRevokedAt: data.access_revoked_at,
    anonymizedAt: data.anonymized_at,
  };
}
