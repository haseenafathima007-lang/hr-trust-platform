"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** Inline approve / reject (with required note) for the signed-in approver. */
export function DecisionControls({
  requestId,
  employeeName,
}: {
  requestId: string;
  employeeName: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "rejecting">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteId = `note-${requestId}`;

  async function decide(decision: "approved" | "rejected") {
    if (decision === "rejected" && note.trim().length < 5)
      return setError("Give a reason of at least 5 characters.");
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/leave/${requestId}/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision, note: note.trim() || undefined }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      toast(b?.error?.message ?? "Could not save the decision.", "error");
      return setError(b?.error?.message ?? "Could not save the decision.");
    }
    toast(`Decision saved for ${employeeName}.`);
    router.refresh();
  }

  return (
    <div className="mt-3">
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void decide("approved")}
            className="min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white disabled:opacity-50"
            aria-label={`Approve leave for ${employeeName}`}
          >
            {busy ? "Saving…" : "Approve"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("rejecting")}
            className="min-h-11 rounded-md border border-red-300 px-4 font-medium text-red-800"
            aria-label={`Reject leave for ${employeeName}`}
          >
            Reject
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void decide("rejected");
          }}
        >
          <label htmlFor={noteId} className="block text-sm font-medium">
            Reason for rejecting (required)
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="mt-1 w-full rounded-md border border-slate-300 p-2"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 rounded-md bg-red-700 px-4 font-medium text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Reject"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("idle");
                setError(null);
              }}
              className="min-h-11 px-3 underline"
            >
              Back
            </button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          <span aria-hidden="true">⚠ </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}
