"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RunCheckForm({ defaultPeriod }: { defaultPeriod: string }) {
  const router = useRouter();
  const [period, setPeriod] = useState(defaultPeriod);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/payroll/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      id?: string;
      error?: { message?: string };
    } | null;
    if (!res?.ok || !body?.id) {
      setBusy(false);
      return setError(
        body?.error?.message ?? "The check could not run. Please try again.",
      );
    }
    router.push(`/payroll/checks/${body.id}`);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4"
    >
      <label className="flex flex-col text-sm font-medium">
        Month
        <input
          type="month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          required
          className="mt-1 min-h-11 rounded-md border border-slate-300 px-2 font-normal"
        />
      </label>
      <button
        type="submit"
        disabled={busy || !period}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
      >
        {busy ? "Checking payroll inputs…" : "Run pre-payroll check"}
      </button>
      <div aria-live="polite" className="w-full">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
