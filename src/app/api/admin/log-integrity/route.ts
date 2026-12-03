import { requireRole } from "@/lib/auth/session";
import { ok, withHandler } from "@/lib/http";
import { checkLogIntegrity } from "@/lib/privacy/integrity";

/** GET (admin): recompute the audit_log and access_log hash chains for the org (PRV-6). */
export const GET = withHandler(async () => {
  const session = await requireRole("admin");
  const response = ok(await checkLogIntegrity(session.orgId));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
