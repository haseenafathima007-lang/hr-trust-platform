/** Display helpers safe for client components. Dates are calendar dates; times are shown in IST. */
const dateFmt = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const timeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

export const formatDate = (iso: string) =>
  dateFmt.format(new Date(`${iso}T00:00:00Z`));
export const formatRange = (start: string, end: string) =>
  start === end
    ? formatDate(start)
    : `${formatDate(start)} – ${formatDate(end)}`;
export const formatIst = (ts: string) => `${timeFmt.format(new Date(ts))} IST`;
export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

export const STATUS_META: Record<
  string,
  { label: string; icon: string; style: string }
> = {
  submitted: {
    label: "Submitted",
    icon: "•",
    style: "bg-slate-100 text-slate-800 border-slate-300",
  },
  pending: {
    label: "Waiting for approval",
    icon: "◷",
    style: "bg-amber-100 text-amber-900 border-amber-300",
  },
  escalated: {
    label: "Escalated",
    icon: "⇧",
    style: "bg-orange-100 text-orange-900 border-orange-300",
  },
  approved: {
    label: "Approved",
    icon: "✓",
    style: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
  auto_approved: {
    label: "Auto-approved",
    icon: "✓",
    style: "bg-emerald-100 text-emerald-900 border-emerald-300",
  },
  rejected: {
    label: "Rejected",
    icon: "✕",
    style: "bg-red-100 text-red-900 border-red-300",
  },
  cancelled: {
    label: "Cancelled",
    icon: "⊘",
    style: "bg-slate-100 text-slate-700 border-slate-300",
  },
};
