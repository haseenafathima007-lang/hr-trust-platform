import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logDenied } from "@/lib/audit";
import type { Database } from "@/lib/db/types";
import { AppError } from "@/lib/http";
import {
  allows,
  fieldGroup,
  type Need,
  type Relation,
  type Role,
} from "./permissions";

/** The signed-in caller, as carried by EmployeeContext and friends. */
export interface GuardSession {
  supabase: SupabaseClient<Database>;
  orgId: string;
  employeeId: string;
  role: Role;
}

const NEED_WORDS: Record<Need, string> = {
  view: "View",
  reveal: "Reveal",
  export: "Export",
  write: "Change",
  request: "Change request",
  approve: "Approval",
};

/** How `subjectEmployeeId` relates to the caller. Only managers need a database lookup. */
export async function relationTo(
  session: GuardSession,
  subjectEmployeeId: string | null,
): Promise<Relation> {
  if (subjectEmployeeId === null) return "all";
  if (subjectEmployeeId === session.employeeId) return "self";
  if (session.role !== "manager") return "other";
  const { data, error } = await session.supabase.rpc("is_manager_of", {
    target: subjectEmployeeId,
  });
  if (error) throw new AppError("INTERNAL", "Permission check failed", 500);
  return data ? "report" : "other";
}

/**
 * PRV-3. Checks SECURITY_MODEL §3 (src/lib/auth/permissions.ts) for `need` on `field` of
 * `subjectEmployeeId` (null = an org-wide action such as a payroll export or the review queue).
 * On failure writes an access_log 'denied' row, then throws FORBIDDEN, or NOT_FOUND when
 * `hideExistence` is set (direct lookups by id must not confirm that a record exists).
 * This mirrors RLS for clear errors and logging; RLS stays the enforcement.
 */
export async function guardSubjectAccess(input: {
  session: GuardSession;
  subjectEmployeeId: string | null;
  field: string;
  need: Need;
  hideExistence?: boolean;
}): Promise<Relation> {
  const { session, subjectEmployeeId, field, need } = input;
  fieldGroup(field); // unknown field names fail loudly, before any check
  const relation = await relationTo(session, subjectEmployeeId);
  if (allows(session.role, relation, field, need)) return relation;
  await logDenied(session.supabase, {
    subjectEmployeeId,
    field,
    reason: `${NEED_WORDS[need]} not permitted for the ${session.role} role`,
  });
  if (input.hideExistence)
    throw new AppError("NOT_FOUND", "Employee not found", 404);
  throw new AppError("FORBIDDEN", "Access denied", 403);
}
