"use client";

import { toast } from "@/lib/toast";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clientValidate } from "@/lib/employees/client-validate";

export function ChangeRequestButton({
  employeeId,
  field,
  label,
}: {
  employeeId: string;
  field: string;
  label: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = `cr-${field}-title`;

  function close() {
    dialog.current?.close();
    setValue("");
    setError(null);
    if (done) router.refresh();
    setDone(false);
  }

  async function submit() {
    const problem = clientValidate(field, value);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/employees/${employeeId}/change-requests`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ field, newValue: value.trim() }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setError(body?.error?.message ?? "Could not send the request.");
    }
    setValue("");
    setDone(true);
    toast(`${label} change sent to HR for approval.`);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="min-h-11 rounded-md px-3 text-sm underline"
        aria-label={`Request change to ${label}`}
      >
        Request change
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={close}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg p-0 backdrop:bg-slate-900/50"
      >
        <div className="p-5">
          <h2 id={titleId} className="text-lg font-semibold">
            Change your {label}
          </h2>
          {done ? (
            <div aria-live="polite">
              <p className="mt-3">
                Sent. HR will confirm the change before it shows on your record.
              </p>
              <button
                type="button"
                onClick={close}
                className="mt-4 min-h-11 rounded-md bg-slate-900 px-4 text-white"
              >
                Close
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <label
                htmlFor={`${titleId}-value`}
                className="mt-4 block font-medium"
              >
                New {label}
              </label>
              <input
                id={`${titleId}-value`}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                className="mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3"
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
                  {busy ? "Sending…" : "Send to HR"}
                </button>
                <button
                  type="button"
                  onClick={close}
                  className="min-h-11 rounded-md px-3 underline"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
