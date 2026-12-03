import { describe, expect, test } from "vitest";
import { workingDates, workingDays } from "@/lib/approvals/working-days";

// 2026-12-07 is a Monday.
describe("workingDays (APR-1)", () => {
  test.each([
    ["single weekday", "2026-12-07", "2026-12-07", [], 1],
    ["Mon–Fri", "2026-12-07", "2026-12-11", [], 5],
    ["Fri–Mon spans a weekend", "2026-12-11", "2026-12-14", [], 2],
    ["weekend only", "2026-12-12", "2026-12-13", [], 0],
    ["two full weeks", "2026-12-07", "2026-12-20", [], 10],
    ["holiday on a weekday", "2026-12-07", "2026-12-11", ["2026-12-09"], 4],
    [
      "holiday on a weekend is not double-counted",
      "2026-12-07",
      "2026-12-13",
      ["2026-12-12"],
      5,
    ],
    ["end before start", "2026-12-08", "2026-12-07", [], 0],
    [
      "across a month and year boundary",
      "2026-12-31",
      "2027-01-04",
      ["2027-01-01"],
      2,
    ],
  ])("%s", (_l, start, end, holidays, expected) =>
    expect(workingDays(start, end, holidays)).toBe(expected),
  );

  test("weekly offs are a parameter", () => {
    // Six-day week: only Sunday off.
    expect(workingDays("2026-12-07", "2026-12-13", [], [0])).toBe(6);
    expect(workingDates("2026-12-11", "2026-12-14")).toEqual([
      "2026-12-11",
      "2026-12-14",
    ]);
  });
});
