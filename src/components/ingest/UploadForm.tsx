"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { formatBytes } from "@/lib/ingest/labels";
import {
  ACCEPT_ATTRIBUTE,
  MAX_FILES,
  validateUploads,
  type UploadIssue,
} from "@/lib/ingest/upload";
import { ErrorText } from "./ui";

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; percent: number }
  | { kind: "error"; message: string };

export function UploadForm() {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [serverIssues, setServerIssues] = useState<UploadIssue[]>([]);

  const issues = files.length
    ? validateUploads(files.map((f) => ({ name: f.name, size: f.size })))
    : [];
  const allIssues = [...issues, ...serverIssues];
  const fileIssue = (i: number) => allIssues.filter((x) => x.index === i);
  const batchIssues = allIssues.filter((x) => x.index === -1);

  function add(list: FileList | null) {
    if (!list) return;
    // Copy now: FileList is live and the input is cleared right after this call.
    const added = Array.from(list);
    setServerIssues([]);
    setPhase({ kind: "idle" });
    setFiles((prev) => [...prev, ...added]);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    add(e.dataTransfer.files);
  }

  function upload() {
    if (issues.length || files.length === 0) return;
    const form = new FormData();
    for (const f of files) form.append("files", f);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/imports");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        setPhase({
          kind: "uploading",
          percent: Math.round((e.loaded / e.total) * 100),
        });
    };
    xhr.onload = () => {
      const body = xhr.response as {
        batchId?: string;
        error?: { message: string; details?: UploadIssue[] };
      } | null;
      if (xhr.status === 201 && body?.batchId) {
        router.push(`/imports/${body.batchId}/mapping`);
        return;
      }
      if (body?.error?.details)
        setServerIssues(
          body.error.details.map((d) => ({
            ...d,
            fileName: files[d.index]?.name ?? "",
          })),
        );
      setPhase({
        kind: "error",
        message: body?.error?.message ?? "Upload failed. Please try again.",
      });
    };
    xhr.onerror = () =>
      setPhase({ kind: "error", message: "Network error. Please try again." });
    setPhase({ kind: "uploading", percent: 0 });
    xhr.send(form);
  }

  const busy = phase.kind === "uploading";

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-lg border-2 border-dashed p-6 text-center transition ${dragging ? "border-slate-900 bg-slate-100" : "border-slate-300 bg-white"}`}
      >
        <p className="font-medium">Drag and drop files here</p>
        <p className="mt-1 text-sm text-slate-600">
          .xlsx, .csv, .pdf, .png or .jpg · up to 10 MB each · up to {MAX_FILES}{" "}
          files
        </p>
        <label
          htmlFor={inputId}
          className="mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-md border border-slate-400 px-4 font-medium focus-within:outline-2 focus-within:outline-slate-900 hover:bg-slate-50"
        >
          Choose files
        </label>
        <input
          id={inputId}
          ref={input}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="sr-only"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 ? (
        <section aria-labelledby="file-list-heading">
          <h2 id="file-list-heading" className="mb-2 font-semibold">
            Selected files ({files.length})
          </h2>
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {files.map((f, i) => (
              <li
                key={`${f.name}-${i}`}
                className="flex flex-wrap items-start gap-3 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{f.name}</p>
                  <p className="text-sm text-slate-600">
                    {formatBytes(f.size)}
                  </p>
                  {fileIssue(i).map((x) => (
                    <ErrorText key={x.code}>{x.message}</ErrorText>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setServerIssues([]);
                    setFiles((prev) => prev.filter((_, j) => j !== i));
                  }}
                  className="min-h-11 rounded-md px-3 text-sm underline disabled:opacity-50"
                  aria-label={`Remove ${f.name}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {batchIssues.map((x) => (
        <ErrorText key={x.code}>{x.message}</ErrorText>
      ))}

      <div aria-live="polite" className="min-h-6">
        {phase.kind === "uploading" ? (
          <div>
            <p className="text-sm">Uploading… {phase.percent}%</p>
            <progress
              className="mt-1 h-2 w-full"
              max={100}
              value={phase.percent}
              aria-label="Upload progress"
            />
          </div>
        ) : null}
        {phase.kind === "error" ? <ErrorText>{phase.message}</ErrorText> : null}
      </div>

      <button
        type="button"
        onClick={upload}
        disabled={busy || files.length === 0 || issues.length > 0}
        className="min-h-11 rounded-md bg-slate-900 px-5 font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Uploading…" : "Upload and continue"}
      </button>
    </div>
  );
}
