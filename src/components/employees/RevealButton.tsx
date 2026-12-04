"use client";

import { useEffect, useRef, useState } from "react";

const SHOW_SECONDS = 30;

/**
 * Reveal one sensitive value after a reason (≥ 10 chars); shows it for 30 s, then re-masks.
 * `attempt` is for roles without reveal rights (managers and salary): the dialog says up front that
 * the request will be refused and logged, and the employee will see it (PRV-3/PRV-4).
 */
export function RevealButton({
  employeeId,
  field,
  label,
  attempt = false,
}: {
  employeeId: string;
  field: string;
  label: string;
  attempt?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [value, setValue] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = `reveal-${field}-title`;

  // While a value is shown: count down every second, and re-mask after SHOW_SECONDS.
  useEffect(() => {
    if (!value) return;
    const tick = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    const hide = setTimeout(() => {
      setValue(null);
      dialog.current?.close();
    }, SHOW_SECONDS * 1000);
    return () => {
      clearInterval(tick);
      clearTimeout(hide);
    };
  }, [value]);

  function close() {
    setValue(null);
    setReason("");
    setError(null);
    dialog.current?.close();
  }

  async function submit() {
    if (reason.trim().length < 10)
      return setError("Give a reason of at least 10 characters.");
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/employees/${employeeId}/reveal`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ field, reason: reason.trim() }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as {
      value?: string;
      error?: { message?: string };
    } | null;
    if (res?.status === 403)
      return setError(
        `Blocked: your role can't see ${label.toLowerCase()}. This attempt was logged, and the employee can see it on their privacy page.`,
      );
    if (!res?.ok || !body?.value)
      return setError(body?.error?.message ?? "Could not reveal this value.");
    setValue(body.value);
    setLeft(SHOW_SECONDS);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="min-h-11 rounded-md px-3 text-sm underline"
        aria-label={`${attempt ? "Try to view" : "Reveal"} ${label}`}
      >
        {attempt ? "Try to view" : "Reveal"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={close}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg p-0 backdrop:bg-slate-900/50"
      >
        <div className="p-5">
          <h2 id={titleId} className="text-lg font-semibold">
            {attempt ? "Try to view" : "Reveal"} {label}
          </h2>
          {value ? (
            <div aria-live="polite">
              <p className="mt-3 rounded-md bg-slate-100 p-3 font-mono text-lg break-all">
                {value}
              </p>
              <p className="mt-2 text-sm text-slate-600">
                Hides again in {left} s. This view was logged.
              </p>
              <button
                type="button"
                onClick={close}
                className="mt-4 min-h-11 rounded-md bg-slate-900 px-4 text-white"
              >
                Hide now
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <p className="mt-2 text-sm text-slate-600">
                {attempt
                  ? "Your role can't see this value. If you continue, the request is refused, logged with your reason, and shown to the employee."
                  : "Every reveal is logged with your reason and shown to the employee."}
              </p>
              <label
                htmlFor={`${titleId}-reason`}
                className="mt-4 block font-medium"
              >
                Reason (at least 10 characters)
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
                  {busy ? "Checking…" : attempt ? "Try to view" : "Reveal"}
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
