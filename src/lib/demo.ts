import "server-only";
import { requireRole } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { AppError } from "@/lib/http";

/** Demo controls exist only when DEMO_MODE=true, and only for HR and admins (404 otherwise). */
export function demoEnabled(): boolean {
  return env.DEMO_MODE;
}

export async function requireDemoOperator() {
  if (!demoEnabled()) throw new AppError("NOT_FOUND", "Not found", 404);
  return requireRole("hr", "admin");
}
