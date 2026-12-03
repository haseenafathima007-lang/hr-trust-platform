import "server-only";
import { notFound, redirect } from "next/navigation";
import { getSession, requireRole } from "@/lib/auth/session";
import { createServerClient } from "@/lib/db/server";
import type { EmployeeContext } from "./service";

/** Any signed-in role (401 otherwise); RLS decides what is visible. */
export async function requireEmployeeContext(): Promise<EmployeeContext> {
  const s = await requireRole("employee", "manager", "hr", "payroll", "admin");
  return {
    supabase: await createServerClient(),
    orgId: s.orgId,
    employeeId: s.employeeId,
    role: s.role,
  };
}

/** For pages: login redirect, and 404 for roles outside `roles` when given. */
export async function pageEmployeeContext(
  roles?: EmployeeContext["role"][],
): Promise<EmployeeContext> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (roles && !roles.includes(s.role)) notFound();
  return {
    supabase: await createServerClient(),
    orgId: s.orgId,
    employeeId: s.employeeId,
    role: s.role,
  };
}
