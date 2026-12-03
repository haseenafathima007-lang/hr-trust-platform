import "server-only";
import {
  formatLeaveDates,
  notifyRequester,
  sendApprovalLinks,
  sendReminder,
} from "@/lib/actions/leave";
import { escalationTarget } from "@/lib/approvals/routing";
import { slaStatus, slaThresholdsMs } from "@/lib/approvals/sla";
import { createAdminClient } from "@/lib/db/admin";
import { env } from "@/lib/env";

export interface EscalationSummary {
  scanned: number;
  reminded: number;
  escalated: number;
  stuck: number;
}

/**
 * APR-5. Reminders at 24 h, escalation at 48 h since assignment (divided by APPROVAL_SLA_SCALE).
 * Idempotent: remind_leave and escalate_leave are compare-and-set in SQL (escalate uses
 * FOR UPDATE SKIP LOCKED), so a second or concurrent run changes nothing and sends nothing.
 */
export async function runEscalations(
  options: { now?: Date; orgId?: string; scale?: number } = {},
): Promise<EscalationSummary> {
  const admin = createAdminClient();
  const now = options.now ?? new Date();
  const scale = options.scale ?? env.APPROVAL_SLA_SCALE;
  const { remindMs, escalateMs } = slaThresholdsMs(scale);
  const summary: EscalationSummary = {
    scanned: 0,
    reminded: 0,
    escalated: 0,
    stuck: 0,
  };

  let q = admin
    .from("leave_requests")
    .select(
      "id,org_id,employee_id,current_approver_id,escalation_level,assigned_at,reminder_sent_at,status",
    )
    .in("status", ["pending", "escalated"]);
  if (options.orgId) q = q.eq("org_id", options.orgId);
  const { data: open, error } = await q;
  if (error) throw new Error("Escalation scan failed");
  summary.scanned = open?.length ?? 0;
  if (!open?.length) return summary;

  const orgs = [...new Set(open.map((r) => r.org_id))];
  const managerOf = new Map<string, string | null>();
  const hrByOrg = new Map<string, string[]>();
  for (const org of orgs) {
    const people = await admin
      .from("employees")
      .select("id,manager_id")
      .eq("org_id", org)
      .eq("status", "active");
    for (const p of people.data ?? []) managerOf.set(p.id, p.manager_id);
    const hr = await admin
      .from("profiles")
      .select("employee_id")
      .eq("org_id", org)
      .eq("role", "hr")
      .eq("disabled", false);
    hrByOrg.set(
      org,
      (hr.data ?? [])
        .map((h) => h.employee_id)
        .filter((id): id is string => !!id && managerOf.has(id)),
    );
  }

  for (const r of open) {
    const action = slaStatus(
      now,
      { assignedAt: r.assigned_at, reminderSentAt: r.reminder_sent_at },
      scale,
    );
    if (action === "escalate" && r.current_approver_id) {
      const target = escalationTarget(
        r.current_approver_id,
        r.employee_id,
        managerOf,
        hrByOrg.get(r.org_id) ?? [],
      );
      if (!target) {
        summary.stuck++;
        continue;
      }
      const { data: done, error: e } = await admin.rpc("escalate_leave", {
        p_request: r.id,
        p_expected_level: r.escalation_level ?? 0,
        p_assigned_before: new Date(now.getTime() - escalateMs).toISOString(),
        p_new_approver: target,
      });
      if (e) throw new Error("Escalation failed");
      if (!done) continue;
      summary.escalated++;
      await sendApprovalLinks(r.id, "escalated");
      const to = await admin
        .from("employees")
        .select("full_name")
        .eq("id", target)
        .single();
      await notifyRequester(r.id, (l) => ({
        subject: "Your leave request was escalated",
        body: `Your ${l.leaveType} (${formatLeaveDates(l.startDate, l.endDate)}) was not decided in time and is now with ${to.data?.full_name ?? "the next approver"}.`,
      }));
    } else if (action === "remind") {
      const { data: done, error: e } = await admin.rpc("remind_leave", {
        p_request: r.id,
        p_assigned_before: new Date(now.getTime() - remindMs).toISOString(),
      });
      if (e) throw new Error("Reminder failed");
      if (!done) continue;
      summary.reminded++;
      await sendReminder(r.id);
    }
  }
  return summary;
}

export async function escalations(): Promise<void> {
  const s = await runEscalations();
  console.info(
    `escalations: scanned ${s.scanned}, reminded ${s.reminded}, escalated ${s.escalated}, no target ${s.stuck}`,
  );
}
