"use client";

import { useState } from "react";
import type { IntegrityResult } from "@/lib/privacy/integrity";

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Kolkata",
});

function Card({
  title,
  result,
  checkedAt,
}: {
  title: string;
  result: IntegrityResult["auditLog"];
  checkedAt: string;
}) {
  return (
    <section
      aria-label={title}
      className={`rounded-lg border p-5 ${result.ok ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"}`}
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 flex items-center gap-2 font-medium" role="status">
        <span aria-hidden="true">{result.ok ? "✓" : "✕"}</span>
        {result.ok
          ? `Intact · ${result.entries} entries · last checked ${timeFormat.format(new Date(checkedAt))}`
          : `Broken at entry #${result.firstBrokenId}`}
      </p>
      {!result.ok ? (
        <p className="mt-1 text-sm text-red-900">
          Entry #{result.firstBrokenId} or the link before it was changed after
          it was written. Checked {timeFormat.format(new Date(checkedAt))}{" "}
          across {result.entries} entries.
        </p>
      ) : null}
    </section>
  );
}

/** PRV-6: chain status for both logs, with a "Check now" button. */
export function IntegrityCards({ initial }: { initial: IntegrityResult }) {
  const [result, setResult] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/log-integrity", {
      cache: "no-store",
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError("Could not check the logs. Try again.");
    setResult((await res.json()) as IntegrityResult);
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card
          title="Audit log"
          result={result.auditLog}
          checkedAt={result.checkedAt}
        />
        <Card
          title="Access log"
          result={result.accessLog}
          checkedAt={result.checkedAt}
        />
      </div>
      <button
        type="button"
        onClick={() => void check()}
        disabled={busy}
        className="mt-5 min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white disabled:opacity-60"
      >
        {busy ? "Checking…" : "Check now"}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-red-800">
          {error}
        </p>
      ) : null}
    </>
  );
}
