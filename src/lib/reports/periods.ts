/** Calendar periods for report filters, from an IST date (yyyy-mm-dd). Pure. */
import { addDays, weekday } from "@/lib/approvals/dates";

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (iso: string) =>
  iso.split("-").map(Number) as [number, number, number];
const lastDay = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();

export type Range = [string, string];

export function monthRange(today: string, offset = 0): Range {
  const [y0, m0] = parts(today);
  const d = new Date(Date.UTC(y0, m0 - 1 + offset, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`];
}

export function quarterRange(today: string): Range {
  const [y, m] = parts(today);
  const q = Math.floor((m - 1) / 3);
  const end = q * 3 + 3;
  return [
    `${y}-${pad(q * 3 + 1)}-01`,
    `${y}-${pad(end)}-${pad(lastDay(y, end))}`,
  ];
}

export function yearRange(today: string): Range {
  const [y] = parts(today);
  return [`${y}-01-01`, `${y}-12-31`];
}

/** Monday to Sunday. */
export function weekRange(today: string): Range {
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  return [monday, addDays(monday, 6)];
}
