/** Fire-and-forget toasts (client). The <Toaster/> in the root layout shows them. */
export type ToastKind = "success" | "error" | "info";

export function toast(message: string, kind: ToastKind = "success"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("app:toast", { detail: { message, kind } }),
  );
}
