"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";

/** Buttons for the hidden /demo page (DEMO_MODE only). */
export function DemoControls({ outbox }: { outbox: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);

  async function call(
    url: string,
    label: string,
    describe: (b: Record<string, unknown>) => string,
  ) {
    setBusy(label);
    const res = await fetch(url, { method: "POST" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    setBusy(null);
    if (!res?.ok || !body) {
      toast(`${label} failed. Try again.`, "error");
      return;
    }
    const text = describe(body);
    setLast(text);
    toast(text);
    router.refresh();
  }

  const button =
    "min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white disabled:opacity-60";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={button}
          disabled={!!busy}
          onClick={() =>
            void call("/api/demo/run-jobs", "Run jobs now", (b) => {
              const e = b.escalations as {
                reminded: number;
                escalated: number;
              };
              const f = b.freshness as { nudged: number };
              const o = b.offboarding as {
                revoked: number;
                anonymized: number;
              };
              return `Jobs ran: ${e.reminded} reminders, ${e.escalated} escalations, ${f.nudged} nudges, ${o.revoked} exits processed.`;
            })
          }
        >
          {busy === "Run jobs now" ? "Running…" : "Run jobs now"}
        </button>
        <button
          type="button"
          className={button}
          disabled={!!busy}
          onClick={() =>
            void call(
              "/api/demo/fast-forward",
              "Fast-forward",
              (b) =>
                `Moved ${b.moved as number} open requests 48 hours back. Run jobs now to escalate.`,
            )
          }
        >
          {busy === "Fast-forward" ? "Moving…" : "Fast-forward approvals 48 h"}
        </button>
        {outbox ? (
          <a
            href="/dev/outbox"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center rounded-md border border-slate-400 px-4 font-medium"
          >
            Open outbox
          </a>
        ) : null}
      </div>
      <p role="status" className="text-slate-700">
        {last ?? "Nothing run yet."}
      </p>
    </div>
  );
}
