"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CanonicalField } from "@/lib/ingest/canonical";
import { FIELD_LABELS } from "@/lib/ingest/labels";
import { ErrorText } from "./ui";

export interface ResolveRow {
  field: CanonicalField;
  existing: {
    value: string | null;
    source: string | null;
    verifiedAt: string | null;
  } | null;
  incoming: {
    value: string | null;
    fileName: string | null;
    rowNumber: number | null;
  };
  conflict: boolean;
}

type Resolution = "linked" | "created" | "discarded";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeZone: "Asia/Kolkata",
});

export function ResolveForm({
  itemId,
  batchId,
  rows,
  canLink,
  open,
}: {
  itemId: string;
  batchId: string;
  rows: ResolveRow[];
  canLink: boolean;
  open: boolean;
}) {
  const router = useRouter();
  const [choices, setChoices] = useState<
    Partial<Record<CanonicalField, "existing" | "incoming">>
  >({});
  const [busy, setBusy] = useState<Resolution | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(resolution: Resolution) {
    setBusy(resolution);
    setError(null);
    try {
      const res = await fetch(`/api/review/${itemId}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resolution,
          ...(resolution === "linked" ? { fieldChoices: choices } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Could not save. Please try again.");
        setBusy(null);
        return;
      }
      toast("Review item resolved.");
      router.push(`/review?batch=${batchId}`);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white">
        {/* Stacks into one card per field below the sm breakpoint (360 px phones). */}
        <table className="block w-full text-left text-sm sm:table">
          <caption className="sr-only">
            Existing record compared with the incoming row
          </caption>
          <thead className="hidden bg-slate-50 sm:table-header-group">
            <tr>
              <th scope="col" className="p-3">
                Field
              </th>
              <th scope="col" className="p-3">
                Existing value
              </th>
              <th scope="col" className="p-3">
                Incoming value
              </th>
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {rows.map((row) => {
              const choice = choices[row.field] ?? "existing";
              const name = `choice-${row.field}`;
              return (
                <tr
                  key={row.field}
                  className={`block border-t border-slate-100 align-top first:border-t-0 sm:table-row sm:first:border-t ${row.conflict ? "bg-amber-50" : ""}`}
                >
                  <th
                    scope="row"
                    className="block px-3 pt-3 font-medium sm:table-cell sm:p-3"
                  >
                    {FIELD_LABELS[row.field]}
                    {row.conflict ? (
                      <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-900">
                        <span aria-hidden="true">⚠</span> Conflict
                      </span>
                    ) : null}
                  </th>
                  <td className="block px-3 pt-2 sm:table-cell sm:p-3">
                    <span className="block text-xs font-semibold tracking-wide text-slate-500 uppercase sm:hidden">
                      Existing
                    </span>
                    {row.conflict && open && canLink ? (
                      <label className="flex min-h-11 items-start gap-2">
                        <input
                          type="radio"
                          name={name}
                          className="mt-1 size-4"
                          checked={choice === "existing"}
                          onChange={() =>
                            setChoices((c) => ({
                              ...c,
                              [row.field]: "existing",
                            }))
                          }
                        />
                        <Value value={row.existing?.value} />
                      </label>
                    ) : (
                      <Value value={row.existing?.value} />
                    )}
                    {row.existing?.value ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {row.existing.source ?? "Existing record"}
                        {row.existing.verifiedAt
                          ? ` · verified ${dateFormat.format(new Date(row.existing.verifiedAt))}`
                          : ""}
                      </p>
                    ) : null}
                  </td>
                  <td className="block px-3 pt-2 pb-3 sm:table-cell sm:p-3">
                    <span className="block text-xs font-semibold tracking-wide text-slate-500 uppercase sm:hidden">
                      Incoming
                    </span>
                    {row.conflict && open && canLink ? (
                      <label className="flex min-h-11 items-start gap-2">
                        <input
                          type="radio"
                          name={name}
                          className="mt-1 size-4"
                          checked={choice === "incoming"}
                          onChange={() =>
                            setChoices((c) => ({
                              ...c,
                              [row.field]: "incoming",
                            }))
                          }
                        />
                        <Value value={row.incoming.value} />
                      </label>
                    ) : (
                      <Value value={row.incoming.value} />
                    )}
                    {row.incoming.value && row.incoming.fileName ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {row.incoming.fileName}, row {row.incoming.rowNumber}
                      </p>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {open ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!canLink || busy !== null}
            onClick={() => void resolve("linked")}
            className="min-h-11 rounded-md bg-slate-900 px-4 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {busy === "linked" ? "Saving…" : "Link and save choices"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void resolve("created")}
            className="min-h-11 rounded-md border border-slate-400 px-4 font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            {busy === "created" ? "Saving…" : "Create as new person"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void resolve("discarded")}
            className="min-h-11 rounded-md border border-red-300 px-4 font-medium text-red-800 hover:bg-red-50 disabled:opacity-50"
          >
            {busy === "discarded" ? "Saving…" : "Discard row"}
          </button>
        </div>
      ) : null}
      {!canLink && open ? (
        <p className="text-sm text-slate-600">
          No matching employee was found, so this row can only be created as new
          or discarded.
        </p>
      ) : null}
      <div aria-live="polite">
        {error ? <ErrorText>{error}</ErrorText> : null}
      </div>
    </div>
  );
}

function Value({ value }: { value: string | null | undefined }) {
  return value ? (
    <span className="font-medium break-words">{value}</span>
  ) : (
    <span className="text-slate-500">Not provided</span>
  );
}
