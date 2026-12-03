import { describe, expect, test } from "vitest";
import { escapeCell, toCsv } from "@/lib/payroll/csv";
import { dayCounts } from "@/lib/payroll/days";
import { periodEnd, shiftMonth, toPeriod } from "@/lib/payroll/period";

describe("period helpers", () => {
  test("parse and shift", () => {
    expect(toPeriod("2026-12")).toBe("2026-12-01");
    expect(toPeriod("2026-02-01")).toBe("2026-02-01");
    expect(() => toPeriod("2026-13")).toThrow();
    expect(periodEnd("2028-02-01")).toBe("2028-02-29");
    expect(shiftMonth("2026-01-01", -1)).toBe("2025-12-01");
  });
});

describe("dayCounts", () => {
  const base = { period: "2026-12-01", holidays: ["2026-12-25"] };
  test("December 2026 has 22 working days after the 25 Dec holiday", () => {
    expect(dayCounts({ ...base, attendance: [], leave: [] }).workingDays).toBe(
      22,
    );
  });
  test("present, half days, paid leave, LOP leave and unexcused absence", () => {
    const counts = dayCounts({
      ...base,
      attendance: [
        { employeeId: "a", date: "2026-12-01", status: "present" },
        { employeeId: "a", date: "2026-12-02", status: "half_day" },
        { employeeId: "a", date: "2026-12-03", status: "absent" },
        { employeeId: "a", date: "2026-12-04", status: "absent" }, // covered by leave below
        { employeeId: "a", date: "2026-12-05", status: "present" }, // Saturday: ignored
        { employeeId: "a", date: "2026-12-07", status: "leave" },
      ],
      leave: [
        {
          employeeId: "a",
          startDate: "2026-12-04",
          endDate: "2026-12-07",
          code: "CL",
          status: "approved",
        },
        {
          employeeId: "a",
          startDate: "2026-12-14",
          endDate: "2026-12-15",
          code: "LOP",
          status: "approved",
        },
      ],
    });
    expect(counts).toEqual({
      workingDays: 22,
      presentDays: 1.5,
      paidLeaveDays: 2,
      lopDays: 3,
    });
  });
  test("joiners and leavers count only their active span", () => {
    expect(
      dayCounts({
        ...base,
        attendance: [],
        leave: [],
        dateOfJoining: "2026-12-14",
      }).workingDays,
    ).toBe(13);
    expect(
      dayCounts({
        ...base,
        attendance: [],
        leave: [],
        dateOfExit: "2026-12-04",
      }).workingDays,
    ).toBe(4);
  });
});

describe("CSV (RFC 4180 + injection guard)", () => {
  test("quotes fields with commas, quotes and newlines", () => {
    expect(escapeCell("plain")).toBe("plain");
    expect(escapeCell("Rao, Asha")).toBe('"Rao, Asha"');
    expect(escapeCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(escapeCell("two\nlines")).toBe('"two\nlines"');
    expect(escapeCell(null)).toBe("");
    expect(
      toCsv([
        ["a", "b"],
        [1, "c,d"],
      ]),
    ).toBe('a,b\r\n1,"c,d"\r\n');
  });
  test("cells that would run as formulas get a leading apostrophe", () => {
    expect(escapeCell('=HYPERLINK("http://x")')).toBe(
      '"\'=HYPERLINK(""http://x"")"',
    );
    expect(escapeCell("+91 90000")).toBe("'+91 90000");
    expect(escapeCell("-5")).toBe("'-5");
    expect(escapeCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCell("\tcmd")).toBe("'\tcmd");
    // Real numbers stay numbers.
    expect(escapeCell(-5)).toBe("-5");
    expect(escapeCell("000099990001")).toBe("000099990001");
  });
});
