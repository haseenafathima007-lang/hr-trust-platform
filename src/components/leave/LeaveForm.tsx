"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { plural } from "@/lib/approvals/format";
import { workingDays } from "@/lib/approvals/working-days";

interface Props {
  types: { code: string; name: string }[];
  balances: { code: string; year: number; balance: number }[];
  holidays: string[];
  today: string;
}

export function LeaveForm({ types, balances, holidays, today }: Props) {
  const router = useRouter();
  const [leaveType, setLeaveType] = useState(types[0]?.code ?? "CL");
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const days = useMemo(
    () =>
      startDate && endDate && endDate >= startDate
        ? workingDays(startDate, endDate, holidays)
        : 0,
    [startDate, endDate, holidays],
  );
  const year = Number((startDate || today).slice(0, 4));
  const balance = balances.find(
    (b) => b.code === leaveType && b.year === year,
  )?.balance;
  const after = balance === undefined ? null : balance - days;
  const problem =
    !startDate || !endDate
      ? "Choose both dates."
      : endDate < startDate
        ? "End date must be on or after the start date."
        : days === 0
          ? "There are no working days in that range."
          : null;

  async function submit() {
    if (problem) return setResult({ kind: "error", text: problem });
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/leave", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim() || undefined,
      }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as {
      status?: string;
      error?: { message?: string };
    } | null;
    if (!res?.ok)
      return setResult({
        kind: "error",
        text: body?.error?.message ?? "Could not submit. Please try again.",
      });
    setResult({
      kind: "ok",
      text:
        body?.status === "auto_approved"
          ? "Approved automatically by policy."
          : "Sent for approval. You'll be notified of the decision.",
    });
    setReason("");
    router.refresh();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4"
      aria-labelledby="request-leave"
    >
      <h2 id="request-leave" className="text-lg font-semibold">
        Request leave
      </h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col text-sm font-medium">
          Leave type
          <select
            value={leaveType}
            onChange={(e) => setLeaveType(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-slate-300 bg-white px-2 font-normal"
          >
            {types.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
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
      <p aria-live="polite" className="rounded-md bg-slate-50 p-3 text-sm">
        <strong>{plural(days, "working day")}</strong> (weekends and holidays
        excluded)
        {leaveType === "LOP"
          ? " · Loss of pay: no balance used."
          : balance === undefined
            ? ` · No ${year} balance on file.`
            : ` · Balance ${balance} → ${after} after this request${after !== null && after < 0 ? " (not enough)" : ""}.`}
      </p>
      <label className="flex flex-col text-sm font-medium">
        Reason (optional)
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          className="mt-1 rounded-md border border-slate-300 p-2 font-normal"
        />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
      >
        {busy ? "Submitting…" : "Submit request"}
      </button>
      <div aria-live="polite">
        {result ? (
          <p
            role={result.kind === "error" ? "alert" : "status"}
            className={
              result.kind === "error" ? "text-red-700" : "text-emerald-800"
            }
          >
            <span aria-hidden="true">
              {result.kind === "error" ? "⚠ " : "✓ "}
            </span>
            {result.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
