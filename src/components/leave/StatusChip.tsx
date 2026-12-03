import { STATUS_META } from "@/lib/approvals/format";

/** Status as icon + text (never colour alone). */
export function StatusChip({ status }: { status: string }) {
  const m = STATUS_META[status] ?? {
    label: status,
    icon: "•",
    style: "bg-slate-100 text-slate-800 border-slate-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-sm font-medium whitespace-nowrap ${m.style}`}
    >
      <span aria-hidden="true">{m.icon}</span>
      {m.label}
    </span>
  );
}
