import "server-only";
import { notFound, redirect } from "next/navigation";
import { guardSubjectAccess } from "@/lib/auth/guard";
import { getSession, requireRole } from "@/lib/auth/session";
import { createServerClient } from "@/lib/db/server";
import type { IngestContext } from "./service";

/**
 * HR/admin only (401/403 otherwise). Uses the signed-in user's client so RLS applies. Import rows
 * and review items hold other people's personal data, so other roles are refused by the permission
 * guard, which logs the attempt (PRV-3).
 */
export async function requireIngestContext(
  field: "import_rows" | "review_items" = "import_rows",
): Promise<IngestContext> {
  const session = await requireRole(
    "employee",
    "manager",
    "hr",
    "payroll",
    "admin",
  );
  const supabase = await createServerClient();
  await guardSubjectAccess({
    session: {
      supabase,
      orgId: session.orgId,
      employeeId: session.employeeId,
      role: session.role,
    },
    subjectEmployeeId: null,
    field,
    need: "view",
  });
  return { supabase, orgId: session.orgId, employeeId: session.employeeId };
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
