import "server-only";
import { notFound, redirect } from "next/navigation";
import { getSession, requireRole } from "@/lib/auth/session";
import { createServerClient } from "@/lib/db/server";
import type { IngestContext } from "./service";

/** HR/admin only (401/403 otherwise). Uses the signed-in user's client so RLS applies. */
export async function requireIngestContext(): Promise<IngestContext> {
  const session = await requireRole("hr", "admin");
  return {
    supabase: await createServerClient(),
    orgId: session.orgId,
    employeeId: session.employeeId,
  };
}

/** For pages: redirect to login without a session, 404 for roles that can't see ingestion. */
export async function pageIngestContext(): Promise<
  IngestContext & { role: string }
> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "hr" && session.role !== "admin") notFound();
  return {
    supabase: await createServerClient(),
    orgId: session.orgId,
    employeeId: session.employeeId,
    role: session.role,
  };
}
