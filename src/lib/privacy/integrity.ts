import "server-only";
import { verifyChain } from "@/lib/audit";
import { createServerClient } from "@/lib/db/server";

export interface IntegrityResult {
  auditLog: { ok: boolean; firstBrokenId: number | null; entries: number };
  accessLog: { ok: boolean; firstBrokenId: number | null; entries: number };
  checkedAt: string;
}

/**
 * PRV-6: recomputes both hash chains in TypeScript with the admin's own session (RLS lets
 * hr/admin read every log row of their org; no service role).
 */
export async function checkLogIntegrity(
  orgId: string,
): Promise<IntegrityResult> {
  const client = await createServerClient();
  const [auditLog, accessLog] = await Promise.all([
    verifyChain({ client, orgId, table: "audit_log" }),
    verifyChain({ client, orgId, table: "access_log" }),
  ]);
  return { auditLog, accessLog, checkedAt: new Date().toISOString() };
}
