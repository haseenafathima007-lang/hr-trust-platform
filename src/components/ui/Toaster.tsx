"use client";

import { useEffect, useState } from "react";
import type { ToastKind } from "@/lib/toast";

interface Item {
  id: number;
  message: string;
  kind: ToastKind;
}

const STYLES: Record<ToastKind, string> = {
  success: "border-emerald-700 bg-emerald-50 text-emerald-950",
  error: "border-red-700 bg-red-50 text-red-950",
  info: "border-slate-700 bg-white text-slate-950",
};
const ICON: Record<ToastKind, string> = { success: "✓", error: "!", info: "i" };

/** Announces action results politely to screen readers; each toast also has a text label. */
export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    let next = 1;
    const onToast = (e: Event) => {
      const { message, kind } = (
        e as CustomEvent<{ message: string; kind: ToastKind }>
      ).detail;
      const id = next++;
      setItems((list) => [...list.slice(-2), { id, message, kind }]);
      window.setTimeout(
        () => setItems((list) => list.filter((t) => t.id !== id)),
        kind === "error" ? 8000 : 4000,
      );
    };
    window.addEventListener("app:toast", onToast);
    return () => window.removeEventListener("app:toast", onToast);
  }, []);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-4 sm:items-end"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-sm items-start gap-2 rounded-lg border-l-4 p-3 shadow-lg ${STYLES[t.kind]}`}
        >
          <span aria-hidden="true" className="font-bold">
            {ICON[t.kind]}
          </span>
          <span>
            <span className="sr-only">
              {t.kind === "error"
                ? "Error: "
                : t.kind === "success"
                  ? "Done: "
                  : ""}
            </span>
            {t.message}
          </span>
          <button
            type="button"
            onClick={() =>
              setItems((list) => list.filter((x) => x.id !== t.id))
            }
            className="ml-2 min-h-6 min-w-6 rounded font-bold"
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
