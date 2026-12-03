import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { createAdminClient } from "@/lib/db/admin";
import { z } from "zod";
import { AppError } from "@/lib/http";
type Client = SupabaseClient<Database>;
type Event = { supabase: Client; orgId: string; actorId: string };
export async function writeAudit(
  e: Event & {
    entity: string;
    entityId: string;
    action: string;
    before: Json;
    after: Json;
  },
) {
  const { data, error } = await e.supabase.rpc("append_audit", {
    p_org_id: e.orgId,
    p_actor_id: e.actorId,
    p_entity: e.entity,
    p_entity_id: e.entityId,
    p_action: e.action,
    p_before: e.before,
    p_after: e.after,
  });
  if (error) throw new Error("Audit append failed");
  return data;
}
export async function writeAccess(
  e: Event & {
    subjectEmployeeId: string;
    field: string;
    action: Database["public"]["Enums"]["access_action"];
    reason: string;
  },
) {
  const { data, error } = await e.supabase.rpc("append_access", {
    p_org_id: e.orgId,
    p_actor_id: e.actorId,
    p_subject_employee_id: e.subjectEmployeeId,
    p_field_name: e.field,
    p_action: e.action,
    p_reason: e.reason,
  });
  if (error) throw new Error("Access append failed");
  return data;
}
export async function verifyChain({
  admin,
  orgId,
  table,
}: {
  admin: Client;
  orgId: string;
  table: "audit_log" | "access_log";
}) {
  const { data, error } = await admin.rpc("first_broken_log", {
    p_org: orgId,
    p_table: table,
  });
  if (error) throw new Error("Log verification failed");
  return { ok: data === null, firstBrokenId: data };
}
export async function readAuditedCiphertext(e: {
  supabase: Client;
  actorId: string;
  orgId: string;
  employeeId: string;
  field: string;
  reason: string;
}) {
  const user = await e.supabase.auth.getUser();
  if (user.error || !user.data.user) return { status: "denied" } as const;
  const { data, error } = await createAdminClient().rpc("audited_ciphertext", {
    p_user: user.data.user.id,
    p_actor: e.actorId,
    p_org: e.orgId,
    p_employee: e.employeeId,
    p_field: e.field,
    p_reason: e.reason,
  });
  if (error) throw new Error("Audited read failed");
  return z
    .discriminatedUnion("status", [
      z.object({ status: z.literal("denied") }),
      z.object({ status: z.literal("allowed"), cipher: z.string().nullable() }),
    ])
    .parse(data);
}

async function verifiedUserId(supabase: Client): Promise<string> {
  const user = await supabase.auth.getUser();
  if (user.error || !user.data.user)
    throw new AppError("UNAUTHENTICATED", "Sign in required", 401);
  return user.data.user.id;
}

function payrollError(error: { code?: string; message: string }): never {
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", "Payroll check not found", 404);
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  if (error.code === "22023")
    throw new AppError("VALIDATION_FAILED", error.message, 422);
  throw new AppError("INTERNAL", "Payroll read failed", 500);
}

/**
 * Salary ciphertext for the pre-payroll outlier check. The user is verified by Supabase Auth here;
 * the database checks their role and writes one access_log row for the run. Server only.
 */
export async function readPayrollSalaryHistory(
  supabase: Client,
  period: string,
) {
  const { data, error } = await createAdminClient().rpc(
    "payroll_salary_history",
    {
      p_user: await verifiedUserId(supabase),
      p_period: period,
    },
  );
  if (error) payrollError(error);
  return data ?? [];
}

/**
 * Completes the signed-in operator's own running check with the server-computed stats and
 * signature, and writes the 'payroll_check_run' audit entry. Browser sessions cannot update checks
 * (0016), so a check's summary always comes from this server path. Server only.
 */
export async function completePayrollCheck(
  supabase: Client,
  checkId: string,
  stats: Record<string, unknown>,
  signature: string,
) {
  const { error } = await createAdminClient().rpc("payroll_complete_check", {
    p_user: await verifiedUserId(supabase),
    p_check: checkId,
    p_stats: stats as Json,
    p_signature: signature,
  });
  if (error) payrollError(error);
}

/**
 * Export ciphertext for a finished, unblocked check. The database refuses while critical flags are
 * unresolved and writes one access_log 'export' row per employee in the same transaction. Server only.
 */
export async function readPayrollExportRows(
  supabase: Client,
  checkId: string,
  format: "generic" | "tally",
) {
  const { data, error } = await createAdminClient().rpc("payroll_export_rows", {
    p_user: await verifiedUserId(supabase),
    p_check: checkId,
    p_format: format,
  });
  if (error) payrollError(error);
  return data ?? [];
}
