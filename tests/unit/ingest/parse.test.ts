import { describe, expect, test } from "vitest";
import * as XLSX from "xlsx";
import { UnsupportedFileError, parseSheet } from "@/lib/ingest/parse";
import { utf8, xlsxBuffer } from "./helpers";

describe("parseSheet: csv", () => {
  test("strips the BOM, trims cells and numbers rows from the header", () => {
    const csv =
      "﻿Name , Mobile,Email\r\n  Asha Rao ,9000010001, a@example.com \r\n\r\nB K,9000010002,b@example.com\r\n";
    const sheet = parseSheet(utf8(csv), "staff.CSV");
    expect(sheet.headers).toEqual(["Name", "Mobile", "Email"]);
    expect(sheet.rows).toEqual([
      { Name: "Asha Rao", Mobile: "9000010001", Email: "a@example.com" },
      { Name: "B K", Mobile: "9000010002", Email: "b@example.com" },
    ]);
    // Blank line 3 is skipped but numbering follows the file.
    expect(sheet.rowNumbers).toEqual([2, 4]);
    expect(sheet.headerRowNumber).toBe(1);
  });

  test("handles quoted commas and semicolon delimiters", () => {
    const sheet = parseSheet(
      utf8('Name;Address;City\n"Rao, Asha";"1, Main Rd";Pune\n'),
      "x.csv",
    );
    expect(sheet.rows[0]).toEqual({
      Name: "Rao, Asha",
      Address: "1, Main Rd",
      City: "Pune",
    });
  });

  test("empty file", () => {
    expect(parseSheet(utf8(""), "empty.csv")).toEqual({
      headers: [],
      rows: [],
      rowNumbers: [],
      headerRowNumber: 0,
    });
    expect(parseSheet(utf8("﻿\r\n \r\n"), "blank.csv").headers).toEqual([]);
  });

  test("header-only file", () => {
    const sheet = parseSheet(utf8("Name,Mobile,Email\r\n"), "h.csv");
    expect(sheet.headers).toEqual(["Name", "Mobile", "Email"]);
    expect(sheet.rows).toEqual([]);
  });

  test("duplicate and blank headers get unique names", () => {
    const sheet = parseSheet(
      utf8("Name,Phone,phone,,Email\nA,1,2,x,e\n"),
      "d.csv",
    );
    expect(sheet.headers).toEqual([
      "Name",
      "Phone",
      "phone (2)",
      "Column 4",
      "Email",
    ]);
    expect(sheet.rows[0]).toMatchObject({
      Phone: "1",
      "phone (2)": "2",
      "Column 4": "x",
    });
  });

  test("a column with all blanks is kept as empty strings", () => {
    const sheet = parseSheet(
      utf8("Name,Notes,Email\nA,,a@example.com\nB,,b@example.com\n"),
      "b.csv",
    );
    expect(sheet.rows.map((r) => r.Notes)).toEqual(["", ""]);
  });

  test("Unicode (Devanagari) names survive", () => {
    const sheet = parseSheet(
      utf8("नाम,Mobile,Email\nरमेश कुमार,9000010001,r@example.com\n"),
      "u.csv",
    );
    expect(sheet.headers[0]).toBe("नाम");
    expect(sheet.rows[0]?.["नाम"]).toBe("रमेश कुमार");
  });

  test("rejects other file types", () => {
    expect(() => parseSheet(utf8("x"), "scan.pdf")).toThrow(
      UnsupportedFileError,
    );
  });
});

describe("parseSheet: xlsx", () => {
  test("uses the first non-empty sheet and detects the header row (>= 3 cells)", () => {
    const buffer = xlsxBuffer({
      Cover: [],
      Data: [
        ["Demo Pvt Ltd employee list"],
        [],
        ["Emp Code", "Name", "DOB"],
        ["HO-1", "  Asha Rao ", 32874],
        [],
        ["HO-2", "B K", "01/02/1990"],
      ],
    });
    const sheet = parseSheet(buffer, "master.xlsx");
    expect(sheet.sheetName).toBe("Data");
    expect(sheet.headerRowNumber).toBe(3);
    expect(sheet.headers).toEqual(["Emp Code", "Name", "DOB"]);
    expect(sheet.rowNumbers).toEqual([4, 6]);
    expect(sheet.rows[0]).toEqual({
      "Emp Code": "HO-1",
      Name: "Asha Rao",
      DOB: "32874",
    });
  });

  test("date-formatted cells become ISO dates", () => {
    const buffer = xlsxBuffer({
      S: [
        ["Name", "DOB", "Code"],
        ["A", 32874, "X"],
      ],
    });
    // Re-open and set a date format on B2, as Excel would store it.
    const wb = XLSX.read(buffer, { type: "array" });
    const ws = wb.Sheets.S as XLSX.WorkSheet;
    (ws.B2 as XLSX.CellObject).z = "dd-mm-yyyy";
    const out = new Uint8Array(
      XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer,
    );
    expect(parseSheet(out, "d.xlsx").rows[0]?.DOB).toBe("1990-01-01");
  });

  test("empty workbook and header-only sheet", () => {
    expect(parseSheet(xlsxBuffer({ A: [] }), "e.xlsx").headers).toEqual([]);
    const headerOnly = parseSheet(
      xlsxBuffer({ A: [["Name", "Mobile", "Email"]] }),
      "h.xlsx",
    );
    expect(headerOnly.headers).toEqual(["Name", "Mobile", "Email"]);
    expect(headerOnly.rows).toEqual([]);
  });
});
