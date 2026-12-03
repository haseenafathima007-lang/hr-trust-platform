import "server-only";
import { nudgePrompt } from "@/lib/actions/handlers";
import { issueToken } from "@/lib/actions/tokens";
import { writeAudit } from "@/lib/audit";
import { createAdminClient } from "@/lib/db/admin";
import {
  orgScore,
  recordScore,
  selectNudges,
  type EmployeeFreshness,
} from "@/lib/freshness";
import { getNotifier } from "@/lib/notify";
import { preferredChannels } from "@/lib/notify/recipients";

export interface FreshnessRunOptions {
  /** Limit to one organization (default: all). */
  orgId?: string;
  /** Limit to these employees (HR "nudge now"). */
  employeeIds?: string[];
  /** Ignore the 7-day limit. Only for HR-initiated runs; logged in audit_log. */
  force?: { actorId: string };
  now?: Date;
}

export interface FreshnessRunSummary {
  scanned: number;
  nudged: number;
  orgScores: Record<string, number>;
}

async function inputs(orgId: string, employeeIds?: string[]) {
  const { data, error } = await createAdminClient().rpc("freshness_inputs", {
    p_org: orgId,
    p_ids: (employeeIds ?? null) as string[],
  });
  if (error) throw new Error("Freshness inputs failed");
  const byEmployee = new Map<
    string,
    EmployeeFreshness & { fullName: string }
  >();
  for (const r of data ?? []) {
    const rec = byEmployee.get(r.employee_id) ?? {
      employeeId: r.employee_id,
      fullName: r.full_name,
      status: r.status,
      fields: [],
    };
    (rec.fields as { field: string; verifiedAt: string | null }[]).push({
      field: r.field_name,
      verifiedAt: r.verified_at,
    });
    byEmployee.set(r.employee_id, rec);
  }
  return [...byEmployee.values()];
}

/** FRS-3: score every record, pick at most one stale field per employee, send signed nudge links. */
export async function runFreshness(
  options: FreshnessRunOptions = {},
): Promise<FreshnessRunSummary> {
  const admin = createAdminClient();
  const now = options.now ?? new Date();
  const orgs = options.orgId
    ? [options.orgId]
    : ((await admin.from("organizations").select("id")).data ?? []).map(
        (o) => o.id,
      );
  const summary: FreshnessRunSummary = { scanned: 0, nudged: 0, orgScores: {} };

  for (const orgId of orgs) {
    const records = await inputs(orgId, options.employeeIds);
    summary.scanned += records.length;
    summary.orgScores[orgId] = orgScore(
      records.map((r) => ({
        status: r.status,
        score: recordScore(r.fields, now),
      })),
    );

    const last = await admin
      .from("nudges")
      .select("employee_id,sent_at")
      .eq("org_id", orgId)
      .gte("sent_at", new Date(now.getTime() - 8 * 86_400_000).toISOString());
    if (last.error) throw new Error("Nudge history failed");
    const lastByEmployee = new Map<string, string>();
    for (const n of last.data ?? [])
      if (
        n.sent_at &&
        (!lastByEmployee.has(n.employee_id) ||
          n.sent_at > (lastByEmployee.get(n.employee_id) as string))
      )
        lastByEmployee.set(n.employee_id, n.sent_at);

    const picks = selectNudges(records, now, lastByEmployee, {
      ignoreCooldown: !!options.force,
    });
    if (picks.length === 0) continue;
    if (options.force) {
      await writeAudit({
        supabase: admin,
        orgId,
        actorId: options.force.actorId,
        entity: "freshness",
        entityId: orgId,
        action: "nudge_forced",
        before: null,
        after: { employee_ids: picks.map((p) => p.employeeId) },
      });
    }
    const channels = await preferredChannels(
      orgId,
      picks.map((p) => p.employeeId),
    );

    for (const pick of picks) {
      const channel = channels.get(pick.employeeId) ?? "email";
      const nudge = await admin
        .from("nudges")
        .insert({
          org_id: orgId,
          employee_id: pick.employeeId,
          field_name: pick.field,
          channel,
          status: "sent",
          sent_at: now.toISOString(),
        })
        .select("id")
        .single();
      if (nudge.error || !nudge.data) throw new Error("Nudge insert failed");
      const token = await issueToken({
        orgId,
        purpose: "nudge",
        subjectId: nudge.data.id,
        recipientEmployeeId: pick.employeeId,
      });
      const linked = await admin
        .from("nudges")
        .update({ token_id: token.id })
        .eq("id", nudge.data.id);
      if (linked.error) throw new Error("Nudge update failed");
      const prompt = await nudgePrompt(orgId, pick.employeeId, pick.field);
      await getNotifier().send({
        orgId,
        recipientEmployeeId: pick.employeeId,
        channel,
        subject: `Is your ${prompt.label} still correct?`,
        body: `Hi ${prompt.firstName}, is your ${prompt.label} still ${prompt.masked}? Tap to confirm or update: ${token.url}`,
        linkUrl: token.url,
      });
      summary.nudged++;
    }
  }
  return summary;
}

export async function freshness(): Promise<void> {
  const { scanned, nudged } = await runFreshness();
  console.info(`freshness: scanned ${scanned} records, sent ${nudged} nudges`);
}
