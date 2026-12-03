"use client";

import { useState } from "react";
import { clientValidate, inputTypeFor } from "@/lib/employees/client-validate";

type Outcome = "confirmed" | "updated" | "requested";

const DONE: Record<Outcome, (label: string) => string> = {
  confirmed: (l) => `Thank you. Your ${l} is confirmed.`,
  updated: (l) => `Thank you. Your ${l} has been updated.`,
  requested: (l) =>
    `Thank you. HR will confirm the new ${l} before it shows on your record.`,
};

export function NudgeForm({
  token,
  field,
  label,
  masked,
  firstName,
  needsApproval,
}: {
  token: string;
  field: string;
  label: string;
  masked: string;
  firstName: string;
  needsApproval: boolean;
}) {
  const [mode, setMode] = useState<"ask" | "update">("ask");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function send(choice: "confirm" | "update") {
    if (choice === "update") {
      const problem = clientValidate(field, value);
      if (problem) return setError(problem);
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/actions/${token}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        choice === "update" ? { choice, newValue: value.trim() } : { choice },
      ),
      referrerPolicy: "no-referrer",
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as {
      outcome?: Outcome;
      error?: { message?: string };
    } | null;
    if (!res?.ok || !body?.outcome)
      return setError(
        body?.error?.message ?? "Something went wrong. Please try again.",
      );
    setOutcome(body.outcome);
  }

  if (outcome)
    return (
      <p
        role="status"
        className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-emerald-900"
      >
        <span aria-hidden="true">✓ </span>
        {DONE[outcome](label)}
      </p>
    );

  return (
    <div>
      <h1 className="text-2xl font-semibold">Hi {firstName}</h1>
      <p className="mt-3 text-lg">
        Is your {label} still <strong className="font-mono">{masked}</strong>?
      </p>
      {mode === "ask" ? (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("confirm")}
            className="min-h-12 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
          >
            {busy ? "Saving…" : "Yes, still correct"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("update")}
            className="min-h-12 rounded-md border border-slate-400 px-5 font-medium"
          >
            Update
          </button>
        </div>
      ) : (
        <form
          className="mt-6"
          onSubmit={(e) => {
            e.preventDefault();
            void send("update");
          }}
        >
          <label htmlFor="new-value" className="block font-medium">
            New {label}
          </label>
          <input
            id="new-value"
            type={inputTypeFor(field)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            className="mt-1 min-h-12 w-full rounded-md border border-slate-300 px-3"
            aria-invalid={!!error}
            aria-describedby={needsApproval ? "approval-note" : undefined}
          />
          {needsApproval ? (
            <p id="approval-note" className="mt-2 text-sm text-slate-600">
              HR will confirm this change before it shows on your record.
            </p>
          ) : null}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button
              type="submit"
              disabled={busy}
              className="min-h-12 rounded-md bg-slate-900 px-5 font-medium text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("ask");
                setError(null);
              }}
              className="min-h-12 rounded-md px-5 underline"
            >
              Back
            </button>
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
