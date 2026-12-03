import { addDays, parseIsoDate, weekday } from "./dates";

/** Default weekly off days: Saturday (6) and Sunday (0). */
export const DEFAULT_WEEKLY_OFF: readonly number[] = [6, 0];

/** Working dates in [start, end] (inclusive), excluding weekly offs and holidays (APR-1). */
export function workingDates(
  start: string,
  end: string,
  holidays: Iterable<string> = [],
  weeklyOff: readonly number[] = DEFAULT_WEEKLY_OFF,
): string[] {
  if (parseIsoDate(end) < parseIsoDate(start)) return [];
  const off = new Set(holidays);
  const out: string[] = [];
  for (let d = start; parseIsoDate(d) <= parseIsoDate(end); d = addDays(d, 1)) {
    if (!weeklyOff.includes(weekday(d)) && !off.has(d)) out.push(d);
  }
  return out;
}

export function workingDays(
  start: string,
  end: string,
  holidays: Iterable<string> = [],
  weeklyOff: readonly number[] = DEFAULT_WEEKLY_OFF,
): number {
  return workingDates(start, end, holidays, weeklyOff).length;
}
