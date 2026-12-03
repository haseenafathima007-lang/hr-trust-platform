import { BAND_LABELS, freshnessBand } from "@/lib/freshness";

const STYLES = {
  fresh: "bg-emerald-100 text-emerald-900 border-emerald-300",
  ageing: "bg-amber-100 text-amber-900 border-amber-300",
  stale: "bg-red-100 text-red-900 border-red-300",
} as const;
const ICONS = { fresh: "●", ageing: "◐", stale: "○" } as const;

/** Score with colour, a distinct symbol and a text label (never colour alone). */
export function FreshnessBadge({ score }: { score: number }) {
  const band = freshnessBand(score);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-sm font-medium whitespace-nowrap ${STYLES[band]}`}
    >
      <span aria-hidden="true">{ICONS[band]}</span>
      {BAND_LABELS[band]} · {score}
    </span>
  );
}
