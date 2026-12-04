/**
 * pnpm demo:reset — run after `pnpm db:reset` (the package script runs both). Puts the demo org into
 * the exact state docs/DEMO_SCRIPT.md describes, then prints the logins and the numbers to expect.
 *
 *  1. Freshness: shifts verification dates so the org freshness score starts near 60.
 *  2. Approvals: Manoj is on leave this week and has delegated to Nimbus Demo 006, so Esha's request
 *     goes to the delegate; one older request waits 30 hours (a reminder is due when jobs run, and
 *     "Fast-forward approvals 48 h" on /demo escalates it).
 *  3. Payroll: the planted stories come from the seed (scripts/seed.ts); nothing to add.
 *  4. Clears notifications, so /dev/outbox starts empty.
 *  5. Warms up OCR so the scanned form imports offline (tesseract caches eng.traineddata).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addDays, istToday, weekday } from "@/lib/approvals/dates";
import { createAdminClient } from "@/lib/db/admin";
import { env, publicEnv } from "@/lib/env";
import { orgScore, recordScore } from "@/lib/freshness";
import { extractFromScan } from "@/lib/ingest/ocr";

const ORG = "00000000-0000-4000-8000-000000000001";
const id = (n: number) =>
  "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const MANOJ = id(4);
const DELEGATE = id(6); // Nimbus Demo 006, reports to Manoj
const WAITING = id(7); // Nimbus Demo 007, reports to Manoj
const TARGET = { low: 56, high: 64 };

const admin = createAdminClient();

async function score(): Promise<number> {
  const { data, error } = await admin.rpc("freshness_inputs", {
    p_org: ORG,
    p_ids: null as unknown as string[],
  });
  if (error) throw new Error("Freshness inputs failed");
  const byEmployee = new Map<
    string,
    { status: string; fields: { field: string; verifiedAt: string | null }[] }
  >();
  for (const r of data ?? []) {
    const e = byEmployee.get(r.employee_id) ?? { status: r.status, fields: [] };
    e.fields.push({ field: r.field_name, verifiedAt: r.verified_at });
    byEmployee.set(r.employee_id, e);
  }
  const now = new Date();
  return orgScore(
    [...byEmployee.values()].map((e) => ({
      status: e.status,
      score: recordScore(e.fields, now),
    })),
  );
}

/** Moves every verification date in the org by `days` (negative = older). */
async function shiftVerification(days: number) {
  const { data, error } = await admin
    .from("field_provenance")
    .select("employee_id,field_name,verified_at")
    .eq("org_id", ORG)
    .not("verified_at", "is", null);
  if (error) throw new Error("Provenance read failed");
  for (const row of data ?? []) {
    const shifted = new Date(
      new Date(row.verified_at as string).getTime() + days * 86_400_000,
    );
    const capped = shifted.getTime() > Date.now() ? new Date() : shifted;
    const { error: e } = await admin
      .from("field_provenance")
      .update({ verified_at: capped.toISOString() })
      .eq("employee_id", row.employee_id)
      .eq("field_name", row.field_name);
    if (e) throw new Error("Provenance update failed");
  }
}

async function freshness() {
  let s = await score();
  for (let i = 0; i < 12 && (s < TARGET.low || s > TARGET.high); i++) {
    await shiftVerification(s > TARGET.high ? -25 : 25);
    s = await score();
  }
  return s;
}

async function leaveType(code: string) {
  const { data, error } = await admin
    .from("leave_types")
    .select("id")
    .eq("org_id", ORG)
    .eq("code", code)
    .single();
  if (error || !data) throw new Error("Leave type missing");
  return data.id;
}

/** Inserts as submitted, then moves to the given status (the guard trigger's allowed path). */
async function plantRequest(r: {
  employee: string;
  type: string;
  start: string;
  end: string;
  days: number;
  status: "pending" | "approved";
  approver: string;
  hoursAgo: number;
  reason: string;
}) {
  const at = new Date(Date.now() - r.hoursAgo * 3_600_000).toISOString();
  const ins = await admin
    .from("leave_requests")
    .insert({
      org_id: ORG,
      employee_id: r.employee,
      leave_type_id: await leaveType(r.type),
      start_date: r.start,
      end_date: r.end,
      days: r.days,
      reason: r.reason,
      status: "submitted",
      created_at: at,
    })
    .select("id")
    .single();
  if (ins.error || !ins.data) throw new Error("Leave insert failed");
  const pending = await admin
    .from("leave_requests")
    .update({
      status: "pending",
      current_approver_id: r.approver,
      assigned_at: at,
      sla_due_at: new Date(Date.parse(at) + 48 * 3_600_000).toISOString(),
    })
    .eq("id", ins.data.id);
  if (pending.error) throw new Error("Leave update failed");
  if (r.status === "approved") {
    const done = await admin
      .from("leave_requests")
      .update({
        status: "approved",
        decided_by: r.approver,
        decided_at: new Date(Date.parse(at) + 2 * 3_600_000).toISOString(),
        current_approver_id: null,
      })
      .eq("id", ins.data.id);
    if (done.error) throw new Error("Leave approve failed");
  }
  return ins.data.id;
}

async function approvals() {
  const today = istToday();
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  // Manoj is away this week (approved by HR) and has delegated his approvals.
  await plantRequest({
    employee: MANOJ,
    type: "EL",
    start: monday,
    end: addDays(monday, 4),
    days: 5,
    status: "approved",
    approver: id(2),
    hoursAgo: 24 * 10,
    reason: "Family function",
  });
  const del = await admin.from("delegations").insert({
    org_id: ORG,
    approver_id: MANOJ,
    delegate_id: DELEGATE,
    start_date: addDays(today, -1),
    end_date: addDays(today, 14),
  });
  if (del.error) throw new Error("Delegation insert failed");
  // One request already waiting 30 hours with the delegate: a reminder is due (24 h), and the
  // 48 h escalation is one "fast-forward" away.
  await plantRequest({
    employee: WAITING,
    type: "SL",
    start: addDays(monday, 14),
    end: addDays(monday, 15),
    days: 2,
    status: "pending",
    approver: DELEGATE,
    hoursAgo: 30,
    reason: "Medical appointment",
  });
}

async function main() {
  if (publicEnv.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:55321")
    throw new Error("demo:reset only runs against the local database");
  const s = await freshness();
  await approvals();
  const cleared = await admin.from("notifications").delete().eq("org_id", ORG);
  if (cleared.error) throw new Error("Notification cleanup failed");
  await extractFromScan(
    new Uint8Array(
      readFileSync(
        join(process.cwd(), "tests/fixtures/demo/joining_form_scan.png"),
      ),
    ),
  ).catch(() => {
    throw new Error(
      "OCR warm-up failed: run once with network so eng.traineddata is cached",
    );
  });

  const lines = [
    "",
    "Demo ready (Nimbus Retail Pvt Ltd). Password for every login: DEMO_PASSWORD in .env.local",
    "  admin@example.com     Asha Admin",
    "  hr@example.com        Hari HR",
    "  payroll@example.com   Pooja Payroll",
    "  manager@example.com   Manoj Manager (on leave this week, delegated to Nimbus Demo 006)",
    "  employee@example.com  Esha Employee (reports to Manoj)",
    "",
    "Expected numbers (docs/DEMO_SCRIPT.md):",
    `  Org freshness score now: ${s} (target ${TARGET.low}-${TARGET.high})`,
    "  Import of the 4 demo files: 136 rows read, 102 new employees, 28 linked, 6 to review, 1 row with errors",
    "  Pre-payroll check after the import: 4 critical issues (6 flags), export blocked",
    "    Esha's unrecorded absence, Jaya Joiner with no bank account,",
    "    Nimbus Demo 011 and 012 sharing an account, a shared account found in payroll_bank_details.xlsx",
    "  Pending approvals: 1 waiting 30 h with Nimbus Demo 006 (reminder due when jobs run)",
    `  Demo controls: ${env.DEMO_MODE ? "/demo is enabled" : "set DEMO_MODE=true in .env.local to enable /demo"}`,
  ];
  console.log(lines.join("\n"));
}

void main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Demo reset failed");
  process.exitCode = 1;
});
