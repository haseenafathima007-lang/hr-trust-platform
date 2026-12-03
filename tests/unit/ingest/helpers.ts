import * as XLSX from "xlsx";

/** Builds an in-memory .xlsx from sheets of rows (arrays of cells). */
export function xlsxBuffer(sheets: Record<string, unknown[][]>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  }
  return new Uint8Array(
    XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer,
  );
}

export const utf8 = (text: string) => new TextEncoder().encode(text);
