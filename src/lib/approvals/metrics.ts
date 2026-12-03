import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/**
 * For dashboards (DSH-1): median minutes from created_at to decided_at for human decisions in the
 * last `sinceDays`, and the share of decided requests that were auto-approved. Uses the caller's
 * client, so RLS decides which requests count.
 */
export async function medianApprovalMinutes(
  supabase: SupabaseClient<Database>,
  orgId: string,
  sinceDays = 30,
) {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("leave_requests")
    .select("status,created_at,decided_at,decided_by")
    .eq("org_id", orgId)
    .gte("created_at", since)
    .in("status", ["approved", "rejected", "auto_approved"]);
  if (error) throw new Error("Approval metrics failed");
  const rows = data ?? [];
  const human = rows.filter(
    (r) => r.status !== "auto_approved" && r.decided_at && r.decided_by,
  );
  const minutes = human.map(
    (r) =>
      (new Date(r.decided_at as string).getTime() -
        new Date(r.created_at).getTime()) /
      60_000,
  );
  const auto = rows.filter((r) => r.status === "auto_approved").length;
  return {
    medianMinutes: median(minutes),
    autoApprovedPct: rows.length
      ? Math.round((auto / rows.length) * 1000) / 10
      : null,
    decided: rows.length,
  };
}
