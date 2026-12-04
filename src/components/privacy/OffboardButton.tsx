"use client";

import { toast } from "@/lib/toast";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  retentionDates,
  yearsText,
  type Retention,
} from "@/lib/privacy/retention";

const dateText = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));

/** PRV-5: HR/admin set an exit date; the dialog lists what will happen before they confirm. */
export function OffboardButton({
  employeeId,
  employeeName,
  retention,
  today,
  initialDate,
}: {
  employeeId: string;
  employeeName: string;
  retention: Retention;
  today: string;
  initialDate?: string | null;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [exitDate, setExitDate] = useState(initialDate ?? today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(exitDate);
  const dates = valid ? retentionDates(exitDate, retention) : null;

  async function confirm() {
    if (!valid) return setError("Choose an exit date.");
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/employees/${employeeId}/offboard`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ exitDate }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setError(b?.error?.message ?? "Could not schedule offboarding.");
    }
    dialog.current?.close();
    toast(`Offboarding scheduled for ${employeeName}.`);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="min-h-11 rounded-md border border-red-700 px-3 font-medium text-red-800"
      >
        {initialDate ? "Change exit date" : "Offboard"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="offboard-title"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg p-0 backdrop:bg-slate-900/50"
      >
        <form
          className="p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <h2 id="offboard-title" className="text-lg font-semibold">
            Offboard {employeeName}
          </h2>
          <label htmlFor="offboard-date" className="mt-4 block font-medium">
            Exit date
          </label>
          <input
            id="offboard-date"
            type="date"
            value={exitDate}
            onChange={(e) => setExitDate(e.target.value)}
            required
            className="mt-1 min-h-11 w-full rounded-md border border-slate-400 px-3"
          />
          {dates ? (
            <div className="mt-4 text-sm">
              <p className="font-medium">What will happen</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>
                  On {dateText(exitDate)}: status changes to Exited, their login
                  is disabled and signed out everywhere, their role becomes
                  employee, and all approval and confirmation links to or about
                  them stop working.
                </li>
                <li>
                  On {dateText(dates.anonymizeAfter)} (
                  {yearsText(retention.personalYears)} later): name, contact
                  details, address, date of birth, emergency contact, PAN,
                  Aadhaar and bank details are removed. Their login is deleted.
                </li>
                <li>
                  Kept: leave, attendance and salary records linked by employee
                  ID until {dateText(dates.payrollRetainUntil)} (
                  {yearsText(retention.payrollYears)}), and all audit and access
                  logs.
                </li>
              </ul>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mt-3 text-red-800">
              {error}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 rounded-md bg-red-700 px-4 font-medium text-white disabled:opacity-60"
            >
              {busy ? "Scheduling…" : "Confirm offboarding"}
            </button>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="min-h-11 rounded-md border border-slate-400 px-4 font-medium"
            >
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
