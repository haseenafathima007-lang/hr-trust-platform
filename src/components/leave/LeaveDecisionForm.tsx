"use client";

import { useState } from "react";
import type { LeaveActionView } from "@/lib/actions/handlers";
import { plural } from "@/lib/approvals/format";

/** No-login approve/reject page (APR-4). Approve links can "Reject instead"; reject links only reject. */
export function LeaveDecisionForm({
  token,
  purpose,
  view,
}: {
  token: string;
  purpose: "approve" | "reject";
  view: LeaveActionView;
}) {
  const [mode, setMode] = useState<"approve" | "reject">(purpose);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function send(choice: "approve" | "reject") {
    if (choice === "reject" && note.trim().length < 5)
      return setError("Give a reason of at least 5 characters.");
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/actions/${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        choice === "reject" ? { choice, note: note.trim() } : { choice },
      ),
      referrerPolicy: "no-referrer",
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as {
      outcome?: string;
      employeeFirstName?: string;
      error?: { message?: string };
    } | null;
    if (!res?.ok || !body?.outcome)
      return setError(
        body?.error?.message ?? "Something went wrong. Please try again.",
      );
    setDone(
      `${body.outcome === "approved" ? "Approved" : "Rejected"}. ${body.employeeFirstName ?? view.firstName} has been notified.`,
    );
  }

  if (done)
    return (
      <div role="status">
        <h1 className="text-2xl font-semibold">
          <span aria-hidden="true">✓ </span>
          {done}
        </h1>
      </div>
    );

  return (
    <div>
      <h1 className="text-2xl font-semibold">
        Leave request from {view.employeeName}
      </h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white p-4">
        <dt className="text-slate-600">Type</dt>
        <dd className="font-medium">{view.leaveType}</dd>
        <dt className="text-slate-600">Dates</dt>
        <dd className="font-medium">{view.dates}</dd>
        <dt className="text-slate-600">Days</dt>
        <dd className="font-medium">{plural(view.days, "working day")}</dd>
        <dt className="text-slate-600">Balance after</dt>
        <dd className="font-medium">
          {view.balanceAfter === null
            ? "Not applicable (loss of pay)"
            : view.balanceAfter < 0
              ? `${view.balanceAfter} (not enough balance)`
              : view.balanceAfter}
        </dd>
        <dt className="text-slate-600">Team away</dt>
        <dd className="font-medium">
          {view.teamOnLeave.length
            ? view.teamOnLeave.join(", ")
            : "Nobody else on these dates"}
        </dd>
        {view.reason ? (
          <>
            <dt className="text-slate-600">Reason</dt>
            <dd>“{view.reason}”</dd>
          </>
        ) : null}
      </dl>
      {mode === "approve" ? (
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("approve")}
            className="min-h-14 rounded-md bg-emerald-700 px-5 text-lg font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Approving…" : "Approve"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("reject")}
            className="min-h-12 rounded-md border border-slate-400 px-5 font-medium"
          >
            Reject instead
          </button>
        </div>
      ) : (
        <form
          className="mt-6"
          onSubmit={(e) => {
            e.preventDefault();
            void send("reject");
          }}
        >
          <label htmlFor="reject-note" className="block font-medium">
            Reason for rejecting (required)
          </label>
          <textarea
            id="reject-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-md border border-slate-300 p-2"
            aria-invalid={!!error}
          />
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button
              type="submit"
              disabled={busy}
              className="min-h-12 rounded-md bg-red-700 px-5 font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Rejecting…" : "Reject"}
            </button>
            {purpose === "approve" ? (
              <button
                type="button"
                onClick={() => {
                  setMode("approve");
                  setError(null);
                }}
                className="min-h-12 px-5 underline"
              >
                Back
              </button>
            ) : null}
          </div>
        </form>
      )}
      <div aria-live="polite">
        {error ? (
          <p role="alert" className="mt-3 text-red-700">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
