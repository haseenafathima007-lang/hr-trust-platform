"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DelegationForm({
  colleagues,
  today,
}: {
  colleagues: { id: string; full_name: string }[];
  today: string;
}) {
  const router = useRouter();
  const [delegateId, setDelegate] = useState(colleagues[0]?.id ?? "");
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/delegations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ delegateId, startDate, endDate }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setMsg({
        kind: "error",
        text: b?.error?.message ?? "Could not save the delegation.",
      });
    }
    setMsg({
      kind: "ok",
      text: "Saved. New requests in this period go to your delegate.",
    });
    router.refresh();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col text-sm font-medium">
          Delegate
          <select
            value={delegateId}
            onChange={(e) => setDelegate(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 bg-white px-2 font-normal"
            required
          >
            {colleagues.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm font-medium">
          From
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStart(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 px-2 font-normal"
            required
          />
        </label>
        <label className="flex flex-col text-sm font-medium">
          To
          <input
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEnd(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 px-2 font-normal"
            required
          />
        </label>
      </div>
      <button
        type="submit"
        disabled={busy || !delegateId}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
      >
        {busy ? "Saving…" : "Set delegate"}
      </button>
      <div aria-live="polite">
        {msg ? (
          <p
            role={msg.kind === "error" ? "alert" : "status"}
            className={
              msg.kind === "error" ? "text-red-700" : "text-emerald-800"
            }
          >
            <span aria-hidden="true">{msg.kind === "error" ? "⚠ " : "✓ "}</span>
            {msg.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
