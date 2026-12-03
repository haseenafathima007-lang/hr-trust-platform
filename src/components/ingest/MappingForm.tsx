"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CANONICAL_FIELDS, type CanonicalField } from "@/lib/ingest/canonical";
import { FIELD_LABELS } from "@/lib/ingest/labels";
import { ErrorText } from "./ui";

export interface MappingFile {
  fileId: string;
  fileName: string;
  source: "ai" | "rules";
  headers: string[];
  sample: Record<string, string>[];
}

type Mapping = Record<string, Record<string, CanonicalField | null>>;

export function MappingForm({
  batchId,
  files,
  initial,
  scanFiles,
}: {
  batchId: string;
  files: MappingFile[];
  initial: Mapping;
  scanFiles: { fileId: string; fileName: string }[];
}) {
  const router = useRouter();
  const [mapping, setMapping] = useState<Mapping>(initial);
  const [state, setState] = useState<
    { kind: "idle" } | { kind: "saving" } | { kind: "error"; message: string }
  >({ kind: "idle" });

  const duplicates = (fileId: string) => {
    const counts = new Map<string, number>();
    for (const f of Object.values(mapping[fileId] ?? {}))
      if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
    return new Set([...counts].filter(([, n]) => n > 1).map(([f]) => f));
  };

  async function submit() {
    setState({ kind: "saving" });
    try {
      const res = await fetch(`/api/imports/${batchId}/mapping`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mapping }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setState({
          kind: "error",
          message: body?.error?.message ?? "Import failed. Please try again.",
        });
        return;
      }
      router.push(`/imports/${batchId}`);
      router.refresh();
    } catch {
      setState({ kind: "error", message: "Network error. Please try again." });
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-8"
    >
      {files.map((file) => {
        const dup = duplicates(file.fileId);
        return (
          <section
            key={file.fileId}
            aria-labelledby={`file-${file.fileId}`}
            className="rounded-lg border border-slate-200 bg-white"
          >
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4">
              <h2 id={`file-${file.fileId}`} className="font-semibold">
                {file.fileName}
              </h2>
              <span
                className={`rounded px-2 py-0.5 text-sm font-medium ${file.source === "ai" ? "bg-violet-100 text-violet-900" : "bg-slate-200 text-slate-800"}`}
              >
                {file.source === "ai"
                  ? "Suggested by AI"
                  : "Suggested by rules"}
              </span>
            </div>
            {file.headers.length === 0 ? (
              <p className="p-4 text-slate-600">
                No columns found in this file.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    Column mapping for {file.fileName}
                  </caption>
                  <thead className="bg-slate-50">
                    <tr>
                      <th scope="col" className="p-3">
                        Column in file
                      </th>
                      <th scope="col" className="p-3">
                        Sample shape (masked)
                      </th>
                      <th scope="col" className="p-3">
                        Maps to
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {file.headers.map((header, i) => {
                      const value = mapping[file.fileId]?.[header] ?? null;
                      const selectId = `map-${file.fileId}-${i}`;
                      return (
                        <tr
                          key={header}
                          className="border-t border-slate-100 align-top"
                        >
                          <th scope="row" className="p-3 font-medium">
                            <label htmlFor={selectId}>{header}</label>
                          </th>
                          <td className="p-3 font-mono text-xs text-slate-600">
                            {file.sample
                              .map((r) => r[header])
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </td>
                          <td className="p-3">
                            <select
                              id={selectId}
                              value={value ?? ""}
                              onChange={(e) =>
                                setMapping((m) => ({
                                  ...m,
                                  [file.fileId]: {
                                    ...m[file.fileId],
                                    [header]: (e.target.value ||
                                      null) as CanonicalField | null,
                                  },
                                }))
                              }
                              className="min-h-11 w-full min-w-48 rounded-md border border-slate-300 bg-white px-2"
                              aria-describedby={
                                value && dup.has(value)
                                  ? `${selectId}-dup`
                                  : undefined
                              }
                            >
                              <option value="">Ignore</option>
                              {CANONICAL_FIELDS.map((f) => (
                                <option key={f} value={f}>
                                  {FIELD_LABELS[f]}
                                </option>
                              ))}
                            </select>
                            {value && dup.has(value) ? (
                              <p
                                id={`${selectId}-dup`}
                                className="mt-1 text-xs text-amber-800"
                              >
                                <span aria-hidden="true">⚠ </span>Several
                                columns map to this field; the first non-empty
                                value is used.
                              </p>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      {scanFiles.length > 0 ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Scanned forms</h2>
          <p className="mt-1 text-sm text-slate-600">
            These are read with OCR after you confirm. Every scanned row goes to
            the review queue.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {scanFiles.map((f) => (
              <li key={f.fileId}>{f.fileName}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div aria-live="polite">
        {state.kind === "saving" ? (
          <p>
            Importing… matching people and building records. This can take a
            minute.
          </p>
        ) : null}
        {state.kind === "error" ? <ErrorText>{state.message}</ErrorText> : null}
      </div>
      <button
        type="submit"
        disabled={state.kind === "saving"}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white hover:bg-slate-700 disabled:opacity-50"
      >
        {state.kind === "saving" ? "Importing…" : "Confirm and import"}
      </button>
    </form>
  );
}
