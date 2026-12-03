import "server-only";
import { sendApprovalLinks } from "@/lib/actions/leave";
import { istToday } from "@/lib/approvals/dates";
import { createAdminClient } from "@/lib/db/admin";

/** Long enough to outlive any retention period; the login is also disabled and later deleted. */
const BAN = "876000h";

export interface OffboardingSummary {
  revoked: number;
  /** Leave requests that were waiting on a leaver and moved to the next approver. */
  rerouted: number;
  anonymized: number;
  failed: number;
}

/**
 * PRV-5, daily (01:00 IST). Idempotent: each step runs only for rows it has not finished.
 *  1. Exit date reached: ban the login (no new sign-ins or refreshes), then in one transaction set
 *     status 'exited', revoke action tokens, downgrade and disable the profile, delete its sessions
 *     and stamp access_revoked_at (offboarding_revoke_access).
 *     Then leave requests waiting on them move to the next approver, who gets fresh links.
 *  2. anonymize_after reached: delete the login, then replace personal fields
 *     (offboarding_anonymize). audit_log and access_log rows are never deleted.
 */
export async function runOffboarding(
  options: { today?: string; orgId?: string } = {},
): Promise<OffboardingSummary> {
  const admin = createAdminClient();
  const today = options.today ?? istToday();
  const summary: OffboardingSummary = {
    revoked: 0,
    rerouted: 0,
    anonymized: 0,
    failed: 0,
  };

  const logins = async (orgId: string, employeeId: string) => {
    const { data, error } = await admin
      .from("profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("employee_id", employeeId);
    if (error) throw new Error("Profile lookup failed");
    return (data ?? []).map((p) => p.id);
  };

  let due = admin
    .from("offboarding")
    .select("employee_id,org_id")
    .is("access_revoked_at", null)
    .lte("exit_date", today);
  if (options.orgId) due = due.eq("org_id", options.orgId);
  const revoke = await due;
  if (revoke.error) throw new Error("Offboarding lookup failed");
  for (const row of revoke.data ?? []) {
    try {
      for (const id of await logins(row.org_id, row.employee_id)) {
        const ban = await admin.auth.admin.updateUserById(id, {
          ban_duration: BAN,
        });
        if (ban.error) throw new Error("Ban failed");
      }
      const { data, error } = await admin.rpc("offboarding_revoke_access", {
        p_employee: row.employee_id,
        p_today: today,
      });
      if (error) throw new Error("Revoke failed");
      if (data) summary.revoked++;
      // Requests waiting on the leaver go to the next approver now, with fresh links.
      const moved = await admin.rpc("offboarding_reroute_approvals", {
        p_employee: row.employee_id,
      });
      if (moved.error) throw new Error("Reroute failed");
      for (const requestId of (moved.data ?? []) as string[]) {
        await sendApprovalLinks(requestId, "new");
        summary.rerouted++;
      }
    } catch {
      summary.failed++;
    }
  }

  let anonymize = admin
    .from("offboarding")
    .select("employee_id,org_id")
    .is("anonymized_at", null)
    .not("access_revoked_at", "is", null)
    .lte("anonymize_after", today);
  if (options.orgId) anonymize = anonymize.eq("org_id", options.orgId);
  const toAnonymize = await anonymize;
  if (toAnonymize.error) throw new Error("Offboarding lookup failed");
  for (const row of toAnonymize.data ?? []) {
    try {
      // The login's email is personal data too; deleting the user also removes its profile.
      for (const id of await logins(row.org_id, row.employee_id)) {
        const removed = await admin.auth.admin.deleteUser(id);
        if (removed.error) throw new Error("Login removal failed");
      }
      const { data, error } = await admin.rpc("offboarding_anonymize", {
        p_employee: row.employee_id,
        p_today: today,
      });
      if (error) throw new Error("Anonymize failed");
      if (data) summary.anonymized++;
    } catch {
      summary.failed++;
    }
  }
  return summary;
}

export async function offboarding(): Promise<void> {
  const s = await runOffboarding();
  console.info(
    `offboarding: revoked ${s.revoked}, rerouted ${s.rerouted}, anonymized ${s.anonymized}, failed ${s.failed}`,
  );
  if (s.failed) process.exitCode = 1;
}
