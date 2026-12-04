"use client";

import { useState } from "react";
import type { AskResponse } from "@/lib/reports/ask";
import { ReportView } from "./ReportView";

const EXAMPLES = [
  "How many people joined each month this year?",
  "Headcount by department",
  "Leave days taken by type this month",
];

export function ReportsClient({
  presets,
}: {
  presets: { id: string; label: string }[];
}) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(url: string, body: unknown) {
    setBusy(true);
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as
      | (AskResponse & { error?: undefined })
      | { error: { message?: string } }
      | null;
    setBusy(false);
    if (!res?.ok || !json || ("error" in json && json.error)) {
      setAnswer(null);
      return setError(
        (json && "error" in json && json.error?.message) ||
          "The report could not run. Please try again.",
      );
    }
    setAnswer(json as AskResponse);
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim().length >= 3)
            void send("/api/reports/ask", { question: question.trim() });
        }}
        className="rounded-lg border border-slate-200 bg-white p-4"
      >
        <label htmlFor="report-question" className="block font-medium">
          Ask a question
        </label>
        <p id="report-hint" className="text-sm text-slate-600">
          Counts and totals about employees, leave and attendance. For example:{" "}
          {EXAMPLES.join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            id="report-question"
            aria-describedby="report-hint"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder={EXAMPLES[0]}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-slate-400 px-3"
          />
          <button
            type="submit"
            disabled={busy || question.trim().length < 3}
            className="min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white disabled:opacity-60"
          >
            {busy ? "Working…" : "Ask"}
          </button>
        </div>
      </form>

      <section aria-labelledby="presets-heading">
        <h2 id="presets-heading" className="mb-2 font-semibold">
          Ready-made questions
        </h2>
        <ul className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setQuestion(p.label);
                  void send("/api/reports/run", { presetId: p.id });
                }}
                className="min-h-11 rounded-full border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-60"
              >
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div aria-live="polite">
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-900"
          >
            {error}
          </p>
        ) : answer?.refused ? (
          <p
            role="status"
            className="rounded-lg border border-slate-300 bg-slate-50 p-4"
          >
            {answer.reason}
          </p>
        ) : answer ? (
          <ReportView answer={answer} />
        ) : null}
      </div>
    </div>
  );
}
