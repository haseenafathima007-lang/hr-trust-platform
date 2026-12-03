/** Pure date helpers shared by parse.ts and normalize.ts. All output is ISO 8601 (yyyy-mm-dd). */

const MS_PER_DAY = 86_400_000;
/** Excel's serial day 0 (with the 1900 leap-year bug folded in for serials >= 61). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

/** Earliest and latest serials we accept as dates: 1900-03-01 to 2199-12-31. */
export const EXCEL_SERIAL_MIN = 61;
export const EXCEL_SERIAL_MAX = 109_574;

export function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d))
    return false;
  if (y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= daysInMonth;
}

export function toIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Converts an Excel serial date (time part ignored) to ISO, or null if out of range. */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  const day = Math.floor(serial);
  if (day < EXCEL_SERIAL_MIN || day > EXCEL_SERIAL_MAX) return null;
  const date = new Date(EXCEL_EPOCH_MS + day * MS_PER_DAY);
  return toIso(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  );
}
