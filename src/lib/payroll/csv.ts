/** RFC 4180 CSV with a guard against formula injection in spreadsheet apps. */

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "number" ? String(value) : value;
  // Text that a spreadsheet would run as a formula gets a leading apostrophe (numbers are left alone).
  if (typeof value === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  return rows.map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
