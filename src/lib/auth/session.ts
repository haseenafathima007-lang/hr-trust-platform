import "server-only";
import { cache } from "react";
import { createServerClient } from "@/lib/db/server";
import type { Database } from "@/lib/db/types";
import { AppError } from "@/lib/http";
export type Role = Database["public"]["Enums"]["app_role"];
export const getSession = cache(async () => {
  const client = await createServerClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return null;
  const { data, error } = await client
    .from("profiles")
    .select("org_id,employee_id,role,disabled")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error("Profile lookup failed");
  if (!data || data.disabled || !data.employee_id) return null;
  const employee = await client
    .from("employees")
    .select("full_name")
    .eq("id", data.employee_id)
    .single();
  if (employee.error) throw new Error("Employee lookup failed");
  return {
    userId: user.id,
    orgId: data.org_id,
    role: data.role,
    employeeId: data.employee_id,
    name: employee.data.full_name,
  };
});
export async function requireRole(...roles: Role[]) {
  const session = await getSession();
  if (!session) throw new AppError("UNAUTHENTICATED", "Sign in required", 401);
  if (!roles.includes(session.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  return session;
}
