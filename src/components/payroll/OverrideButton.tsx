"use client";

import { toast } from "@/lib/toast";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** PAY-4: HR override of one flag with a written reason (≥ 15 characters), audit-logged. */
export function OverrideButton({
  flagId,
  label,
  employeeName,
}: {
  flagId: string;
  label: string;
  employeeName: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = `override-${flagId}`;

  async function save() {
    if (reason.trim().length < 15)
      return setError("Give a reason of at least 15 characters.");
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/payroll/flags/${flagId}/override`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setError(b?.error?.message ?? "Could not save the override.");
    }
    dialog.current?.close();
    toast(`Override recorded for ${employeeName}.`);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="min-h-11 rounded-md border border-slate-400 px-3 text-sm font-medium"
        aria-label={`Override ${label} for ${employeeName}`}
      >
        Override
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-lg p-0 backdrop:bg-slate-900/50"
      >
        <form
          className="p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2 id={titleId} className="text-lg font-semibold">
            Override: {label}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {employeeName}. The reason is saved with your name in the audit log.
          </p>
          <label
            htmlFor={`${titleId}-reason`}
            className="mt-4 block font-medium"
          >
            Reason (at least 15 characters)
          </label>
          <textarea
            id={`${titleId}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-md border border-slate-300 p-2"
            aria-invalid={!!error}
          />
          {error ? (
            <p role="alert" className="mt-2 text-sm text-red-700">
              <span aria-hidden="true">⚠ </span>
              {error}
            </p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 rounded-md bg-slate-900 px-4 text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Override flag"}
            </button>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="min-h-11 px-3 underline"
            >
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
