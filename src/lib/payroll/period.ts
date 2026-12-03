import { addDays, parseIsoDate, toIsoDate } from "@/lib/approvals/dates";

/** "2026-12" or "2026-12-01" → "2026-12-01". */
export function toPeriod(input: string): string {
  const m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(input.trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12)
    throw new Error("Period must look like YYYY-MM");
  return `${m[1]}-${m[2]}-01`;
}

export function periodEnd(period: string): string {
  const d = new Date(parseIsoDate(period));
  return toIsoDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}

export const inPeriod = (date: string | null, period: string) =>
  !!date && date >= period && date <= periodEnd(period);

/** First day of the month `n` months before (negative) or after `period`. */
export function shiftMonth(period: string, n: number): string {
  const d = new Date(parseIsoDate(period));
  return toIsoDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

const dayFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const monthFmt = new Intl.DateTimeFormat("en-IN", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
export const shortDate = (iso: string) =>
  dayFmt.format(new Date(parseIsoDate(iso)));
export const monthLabel = (period: string) =>
  monthFmt.format(new Date(parseIsoDate(period)));

/** Employee active on at least one day of the period. */
export function activeInPeriod(
  e: {
    status: string;
    dateOfJoining: string | null;
    dateOfExit: string | null;
  },
  period: string,
) {
  const end = periodEnd(period);
  if (e.dateOfJoining && e.dateOfJoining > end) return false;
  if (e.dateOfExit && e.dateOfExit < period) return false;
  return e.status === "active" || (!!e.dateOfExit && e.dateOfExit >= period);
}

export { addDays };
