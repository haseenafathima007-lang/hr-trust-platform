import "server-only";
import { writeAudit } from "@/lib/audit";
import { createAdminClient } from "@/lib/db/admin";
import { runEscalations } from "./escalations";
import { runFreshness } from "./freshness";
import { runOffboarding } from "./offboarding";

/** /demo "Run jobs now": the three scheduled jobs for one organization (DEMO_MODE only). */
export async function runJobsNow(orgId: string) {
  const [escalations, freshness, offboarding] = [
    await runEscalations({ orgId }),
    await runFreshness({ orgId }),
    await runOffboarding({ orgId }),
  ];
  return { escalations, freshness, offboarding };
}

/**
 * /demo "Fast-forward approvals 48 h": moves the clock of every open request back by `hours`
 * (created, assigned, reminder and SLA times), so the next job run sends reminders or escalates.
 * Audit-logged. DEMO_MODE only.
 */
export async function fastForwardApprovals(
  orgId: string,
  actorId: string,
  hours = 48,
) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("leave_requests")
    .select("id,created_at,assigned_at,reminder_sent_at,sla_due_at")
    .eq("org_id", orgId)
    .in("status", ["pending", "escalated"]);
  if (error) throw new Error("Open requests lookup failed");
  const back = (ts: string | null) =>
    ts ? new Date(Date.parse(ts) - hours * 3_600_000).toISOString() : null;
  for (const r of data ?? []) {
    const { error: e } = await admin
      .from("leave_requests")
      .update({
        created_at: back(r.created_at) as string,
        assigned_at: back(r.assigned_at),
        reminder_sent_at: back(r.reminder_sent_at),
        sla_due_at: back(r.sla_due_at),
      })
      .eq("id", r.id);
    if (e) throw new Error("Fast-forward failed");
  }
  await writeAudit({
    supabase: admin,
    orgId,
    actorId,
    entity: "organization",
    entityId: orgId,
    action: "demo_fast_forward",
    before: null,
    after: { hours, requests: (data ?? []).length },
  });
  return { moved: (data ?? []).length, hours };
}
