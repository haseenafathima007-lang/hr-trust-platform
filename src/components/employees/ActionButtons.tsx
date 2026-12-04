"use client";

import { toast } from "@/lib/toast";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** Small POST button with inline error, used for decide and nudge-now actions. */
export function PostButton({
  url,
  body,
  label,
  busyLabel,
  done,
  variant = "primary",
}: {
  url: string;
  body: unknown;
  label: string;
  busyLabel: string;
  done?: string;
  variant?: "primary" | "secondary" | "danger";
}) {
  const router = useRouter();
  const [state, setState] = useState<
    { kind: "idle" | "busy" | "done" } | { kind: "error"; message: string }
  >({ kind: "idle" });
  const style = {
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    secondary: "border border-slate-400 hover:bg-slate-50",
    danger: "border border-red-300 text-red-800 hover:bg-red-50",
  }[variant];
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={state.kind === "busy"}
        onClick={async () => {
          setState({ kind: "busy" });
          const res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }).catch(() => null);
          if (!res?.ok) {
            const b = (await res?.json().catch(() => null)) as {
              error?: { message?: string };
            } | null;
            toast(b?.error?.message ?? "Something went wrong.", "error");
            return setState({
              kind: "error",
              message: b?.error?.message ?? "Something went wrong.",
            });
          }
          setState({ kind: "done" });
          router.refresh();
        }}
        className={`min-h-11 rounded-md px-4 font-medium disabled:opacity-50 ${style}`}
      >
        {state.kind === "busy" ? busyLabel : label}
      </button>
      <span aria-live="polite" className="text-sm">
        {state.kind === "done" && done ? done : null}
        {state.kind === "error" ? (
          <span role="alert" className="text-red-700">
            <span aria-hidden="true">⚠ </span>
            {state.message}
          </span>
        ) : null}
      </span>
    </span>
  );
}
