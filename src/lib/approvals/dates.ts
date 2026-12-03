/** ISO calendar-date helpers (yyyy-mm-dd), timezone-free. */
const DAY_MS = 86_400_000;
export const parseIsoDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y as number, (m as number) - 1, d as number);
};
export const toIsoDate = (ms: number) =>
  new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) =>
  toIsoDate(parseIsoDate(iso) + n * DAY_MS);
export const daysBetween = (from: string, to: string) =>
  Math.round((parseIsoDate(to) - parseIsoDate(from)) / DAY_MS);
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (iso: string) => new Date(parseIsoDate(iso)).getUTCDay();
/** Today's date in India (all org dates are IST). */
export const istToday = (now = new Date()) =>
  toIsoDate(now.getTime() + 330 * 60_000);
