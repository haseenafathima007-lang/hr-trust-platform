import Papa from "papaparse";
import * as XLSX from "xlsx";
import { excelSerialToIso } from "./dates";

export interface ParsedSheet {
  /** Unique, trimmed header names. Blank headers become "Column N"; duplicates get " (2)", " (3)". */
  headers: string[];
  /** One record per non-blank data row, keyed by header. Every header is present (blank → ""). */
  rows: Record<string, string>[];
  /** rowNumbers[i] is the 1-based row number of rows[i] in the source file, counting the header row. */
  rowNumbers: number[];
  /** 1-based row number of the detected header row (0 when the file is empty). */
  headerRowNumber: number;
  /** Sheet name for workbooks, undefined for CSV. */
  sheetName?: string;
}

export class UnsupportedFileError extends Error {
  constructor() {
    super("Only .xlsx and .csv files can be parsed as sheets.");
    this.name = "UnsupportedFileError";
  }
}

/** A row becomes the header when it has at least this many non-empty cells. */
export const HEADER_MIN_CELLS = 3;

type Cell = string;
interface RawRow {
  rowNumber: number;
  cells: Cell[];
}

export function parseSheet(
  buffer: Uint8Array | ArrayBuffer,
  fileName: string,
): ParsedSheet {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "csv") return buildSheet(readCsv(bytes));
  if (ext === "xlsx") return readXlsx(bytes);
  throw new UnsupportedFileError();
}

function readCsv(bytes: Uint8Array): RawRow[] {
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  if (text.trim() === "") return [];
  const result = Papa.parse<string[]>(text, {
    skipEmptyLines: false,
    delimiter: "",
  });
  // Papa reports one record per line (except multi-line quoted cells); record index + 1 is the row number.
  return result.data.map((cells, index) => ({
    rowNumber: index + 1,
    cells: cells.map((cell) => clean(cell)),
  }));
}

function readXlsx(bytes: Uint8Array): ParsedSheet {
  // Values only: cached cell values are read, formulas (including external links) are never parsed
  // or evaluated, and VBA is ignored (macro files are refused at upload).
  const workbook = XLSX.read(bytes, {
    type: "array",
    cellDates: false,
    cellNF: true,
    cellFormula: false,
    cellHTML: false,
    bookVBA: false,
  });
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet["!ref"]) continue;
    const rows = readWorksheet(sheet);
    if (rows.some((row) => row.cells.some((cell) => cell !== ""))) {
      return { ...buildSheet(rows), sheetName };
    }
  }
  return buildSheet([]);
}

function readWorksheet(sheet: XLSX.WorkSheet): RawRow[] {
  const range = XLSX.utils.decode_range(sheet["!ref"] as string);
  const rows: RawRow[] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const cells: Cell[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as
        XLSX.CellObject | undefined;
      cells.push(cellText(cell));
    }
    rows.push({ rowNumber: r + 1, cells });
  }
  return rows;
}

function isDateFormat(format: unknown): boolean {
  // SSF is typed as `any` by SheetJS; is_date tests a number format string.
  const ssf = XLSX.SSF as { is_date?: (fmt: string) => boolean };
  return typeof format === "string" && ssf.is_date?.(format) === true;
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  if (cell.t === "n" && typeof cell.v === "number") {
    if (isDateFormat(cell.z)) return excelSerialToIso(cell.v) ?? String(cell.v);
    return String(cell.v);
  }
  if (cell.t === "d" && cell.v instanceof Date) {
    return cell.v.toISOString().slice(0, 10);
  }
  if (cell.t === "b") return cell.v ? "TRUE" : "FALSE";
  if (cell.t === "e") return "";
  return clean(String(cell.v));
}

function clean(value: string): string {
  return value.replace(/ /g, " ").trim();
}

function buildSheet(raw: RawRow[]): ParsedSheet {
  const nonEmpty = raw.filter((row) => row.cells.some((cell) => cell !== ""));
  if (nonEmpty.length === 0)
    return { headers: [], rows: [], rowNumbers: [], headerRowNumber: 0 };

  const headerRow =
    nonEmpty.find(
      (row) =>
        row.cells.filter((cell) => cell !== "").length >= HEADER_MIN_CELLS,
    ) ?? (nonEmpty[0] as RawRow);

  const width = Math.max(
    ...raw
      .filter((row) => row.rowNumber >= headerRow.rowNumber)
      .map((row) => lastNonEmpty(row.cells) + 1),
  );
  const headers = uniqueHeaders(headerRow.cells, width);

  const rows: Record<string, string>[] = [];
  const rowNumbers: number[] = [];
  for (const row of nonEmpty) {
    if (row.rowNumber <= headerRow.rowNumber) continue;
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = row.cells[index] ?? "";
    });
    rows.push(record);
    rowNumbers.push(row.rowNumber);
  }
  return { headers, rows, rowNumbers, headerRowNumber: headerRow.rowNumber };
}

function lastNonEmpty(cells: Cell[]): number {
  for (let i = cells.length - 1; i >= 0; i--) if (cells[i] !== "") return i;
  return -1;
}

function uniqueHeaders(cells: Cell[], width: number): string[] {
  const seen = new Map<string, number>();
  const headers: string[] = [];
  for (let i = 0; i < width; i++) {
    const base =
      (cells[i] ?? "").replace(/\s+/g, " ").trim() || `Column ${i + 1}`;
    const key = base.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    headers.push(count === 1 ? base : `${base} (${count})`);
  }
  return headers;
}
