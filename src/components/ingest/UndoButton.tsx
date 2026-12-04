"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorText } from "./ui";

export function UndoButton({ mergeId }: { mergeId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (
            !window.confirm(
              "Undo this merge? The record goes back to how it was and the row returns to the review queue.",
            )
          )
            return;
          setBusy(true);
          setError(null);
          const res = await fetch(`/api/merges/${mergeId}/undo`, {
            method: "POST",
          }).catch(() => null);
          if (!res?.ok) {
            const body = (await res?.json().catch(() => null)) as {
              error?: { message?: string };
            } | null;
            setError(
              body?.error?.message ?? "Could not undo. Please try again.",
            );
            setBusy(false);
            toast("The merge could not be undone.", "error");
            return;
          }
          toast("Merge undone. The previous record is back.");
          router.refresh();
        }}
        className="min-h-11 rounded-md border border-slate-400 px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
      >
        {busy ? "Undoing…" : "Undo"}
      </button>
      <div aria-live="polite">
        {error ? <ErrorText>{error}</ErrorText> : null}
      </div>
    </div>
  );
}
