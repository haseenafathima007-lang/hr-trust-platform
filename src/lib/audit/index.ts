import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/db/types";
import { createAdminClient } from "@/lib/db/admin";
import { z } from "zod";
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
