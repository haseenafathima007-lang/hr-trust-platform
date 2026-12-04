"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientValidate, inputTypeFor } from "@/lib/employees/client-validate";

export function InlineEdit({
  employeeId,
  field,
  label,
  value,
}: {
  employeeId: string;
  field: string;
  label: string;
  value: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `edit-${field}`;

  if (!editing)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="min-h-11 rounded-md px-3 text-sm underline"
        aria-label={`Edit ${label}`}
      >
        Edit
      </button>
    );

  async function save() {
    const problem = draft.trim() === "" ? null : clientValidate(field, draft);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/employees/${employeeId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [field]: draft.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return setError(
        body?.error?.message ?? "Could not save. Please try again.",
      );
    }
    setEditing(false);
    toast(`${label} updated.`);
    router.refresh();
  }

  return (
    <form
      className="mt-2 flex w-full flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type={inputTypeFor(field)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="min-h-11 min-w-0 flex-1 rounded-md border border-slate-300 px-3"
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        autoFocus
      />
      <button
        type="submit"
        disabled={busy}
        className="min-h-11 rounded-md bg-slate-900 px-4 text-white disabled:opacity-50"
      >
        {busy ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        onClick={() => {
          setEditing(false);
          setDraft(value ?? "");
          setError(null);
        }}
        className="min-h-11 rounded-md px-3 underline"
      >
        Cancel
      </button>
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="w-full text-sm text-red-700"
        >
          <span aria-hidden="true">⚠ </span>
          {error}
        </p>
      ) : null}
    </form>
  );
}
