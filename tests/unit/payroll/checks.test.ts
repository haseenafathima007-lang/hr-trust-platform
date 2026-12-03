import { describe, expect, test } from "vitest";
import { ALL_CHECKS } from "@/lib/payroll/checks";
import { absentNoLeave } from "@/lib/payroll/checks/absent-no-leave";
import { duplicateBank } from "@/lib/payroll/checks/duplicate-bank";
import { exitedPaidFullMonth } from "@/lib/payroll/checks/exited-paid-full-month";
import { joinerNoDocs } from "@/lib/payroll/checks/joiner-no-docs";
import { missingBank } from "@/lib/payroll/checks/missing-bank";
import { isOutlier, payOutlier } from "@/lib/payroll/checks/pay-outlier";
import { staleBank } from "@/lib/payroll/checks/stale-bank";
import { unapprovedSalaryChange } from "@/lib/payroll/checks/unapproved-salary-change";
import { ctx, emp, sal } from "./fixtures";

const absent = (employeeId: string, date: string) => ({
  employeeId,
  date,
  status: "absent",
});
const present = (employeeId: string, date: string) => ({
  employeeId,
  date,
  status: "present",
});

test("PAY-2: eight checks with the spec's severities", () => {
  expect(ALL_CHECKS.map((c) => `${c.code}:${c.severity}`)).toEqual([
    "ABSENT_NO_LEAVE:critical",
    "MISSING_BANK:critical",
    "UNAPPROVED_SALARY_CHANGE:critical",
    "EXITED_PAID_FULL_MONTH:critical",
    "DUPLICATE_BANK:critical",
    "STALE_BANK:warning",
    "JOINER_NO_DOCS:warning",
    "PAY_OUTLIER:warning",
  ]);
});

describe("ABSENT_NO_LEAVE", () => {
  test("groups absences into one flag per employee with runs of consecutive working days", async () => {
    // 4 Dec (Fri) and 7 Dec (Mon) are consecutive working days; 10 Dec stands alone.
    const flags = await absentNoLeave.run(
      ctx({
        attendance: [
          absent("a", "2026-12-01"),
          absent("a", "2026-12-02"),
          absent("a", "2026-12-04"),
          absent("a", "2026-12-07"),
          absent("a", "2026-12-10"),
        ],
      }),
    );
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      employeeId: "a",
      severity: "critical",
      fixUrl: "/leave?employee=a",
    });
    expect(flags[0]?.message).toBe(
      "Absent on 1 Dec and 2 Dec, 4 Dec and 7 Dec, 10 Dec with no approved leave",
    );
  });
  test("three or more consecutive days read as a range", async () => {
    const flags = await absentNoLeave.run(
      ctx({
        attendance: ["2026-12-01", "2026-12-02", "2026-12-03"].map((d) =>
          absent("a", d),
        ),
      }),
    );
    expect(flags[0]?.message).toBe(
      "Absent on 1 Dec–3 Dec with no approved leave",
    );
  });
  test("not flagged: approved leave, weekends, holidays, present days", async () => {
    expect(
      await absentNoLeave.run(
        ctx({
          attendance: [
            absent("a", "2026-12-08"),
            absent("a", "2026-12-05"),
            absent("a", "2026-12-25"),
            present("a", "2026-12-09"),
          ],
          leave: [
            {
              employeeId: "a",
              startDate: "2026-12-08",
              endDate: "2026-12-08",
              code: "CL",
              status: "approved",
            },
          ],
          holidays: ["2026-12-25"],
        }),
      ),
    ).toEqual([]);
  });
  test("someone else's leave does not cover you", async () => {
    const flags = await absentNoLeave.run(
      ctx({
        attendance: [absent("a", "2026-12-08")],
        leave: [
          {
            employeeId: "b",
            startDate: "2026-12-08",
            endDate: "2026-12-08",
            code: "CL",
            status: "approved",
          },
        ],
      }),
    );
    expect(flags).toHaveLength(1);
  });
});

describe("MISSING_BANK", () => {
  test("flags active employees missing an account or IFSC", async () => {
    const flags = await missingBank.run(
      ctx({
        employees: [
          emp("a", { hasBank: false }),
          emp("b", { hasIfsc: false }),
          emp("c", { hasBank: false, hasIfsc: false }),
          emp("d"),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      ["a", "No bank account on file"],
      ["b", "No IFSC on file"],
      ["c", "No bank account or IFSC on file"],
    ]);
    expect(flags[0]?.fixUrl).toBe("/employees/a#bank");
  });
  test("active on any day of the period: exited mid-month counts, exited before or joining after does not", async () => {
    const flags = await missingBank.run(
      ctx({
        employees: [
          emp("mid", {
            hasBank: false,
            status: "exited",
            dateOfExit: "2026-12-10",
          }),
          emp("before", {
            hasBank: false,
            status: "exited",
            dateOfExit: "2026-11-30",
          }),
          emp("later", { hasBank: false, dateOfJoining: "2027-01-04" }),
        ],
      }),
    );
    expect(flags.map((f) => f.employeeId)).toEqual(["mid"]);
  });
});

describe("UNAPPROVED_SALARY_CHANGE", () => {
  test("records effective in the period with no approver", async () => {
    const flags = await unapprovedSalaryChange.run(
      ctx({
        salary: [
          sal("a", "2026-12-01", 50000, null),
          sal("b", "2026-12-01", 50000),
          sal("c", "2026-11-01", 50000, null),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      ["a", "Salary change effective 1 Dec has no approval"],
    ]);
    expect(flags[0]?.fixUrl).toBe("/employees/a#salary");
  });
});

describe("EXITED_PAID_FULL_MONTH", () => {
  test("exit inside the month with attendance marked present after it", async () => {
    const flags = await exitedPaidFullMonth.run(
      ctx({
        employees: [
          emp("a", { status: "exited", dateOfExit: "2026-12-10" }),
          emp("b", { status: "exited", dateOfExit: "2026-12-10" }),
          emp("c", { dateOfExit: "2027-01-15" }),
        ],
        attendance: [
          present("a", "2026-12-10"),
          present("a", "2026-12-11"),
          present("a", "2026-12-14"),
          present("b", "2026-12-09"),
          present("c", "2026-12-11"),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      ["a", "Exited on 10 Dec but marked present on 11 Dec, 14 Dec"],
    ]);
  });
});

describe("DUPLICATE_BANK", () => {
  test("flags every member of a shared-hash group, naming the others, as one issue", async () => {
    const flags = await duplicateBank.run(
      ctx({
        employees: [
          emp("a", { bankAccountHash: "h1" }),
          emp("b", { bankAccountHash: "h1" }),
          emp("c", { bankAccountHash: "h2" }),
          emp("d", { bankAccountHash: null }),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      ["a", "Shares a bank account with Person B"],
      ["b", "Shares a bank account with Person A"],
    ]);
    expect(new Set(flags.map((f) => f.issueKey)).size).toBe(1);
  });
  test("an exited employee from earlier months does not count", async () => {
    expect(
      await duplicateBank.run(
        ctx({
          employees: [
            emp("a", { bankAccountHash: "h1" }),
            emp("b", {
              bankAccountHash: "h1",
              status: "exited",
              dateOfExit: "2026-10-31",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe("STALE_BANK", () => {
  test("not verified in 180 days, or never", async () => {
    const flags = await staleBank.run(
      ctx({
        employees: [
          emp("old", { bankVerifiedAt: "2026-05-01T00:00:00Z" }),
          emp("never", { bankVerifiedAt: null }),
          emp("fresh", { bankVerifiedAt: "2026-07-01T00:00:00Z" }),
          emp("nobank", { hasBank: false, bankVerifiedAt: null }),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.severity])).toEqual([
      ["old", "warning"],
      ["never", "warning"],
    ]);
    expect(flags[1]?.message).toBe("Bank details have never been verified");
  });
});

describe("JOINER_NO_DOCS", () => {
  test("joined this month with no PAN", async () => {
    const flags = await joinerNoDocs.run(
      ctx({
        employees: [
          emp("new", { dateOfJoining: "2026-12-01", hasPan: false }),
          emp("newpan", { dateOfJoining: "2026-12-01" }),
          emp("old", { hasPan: false }),
        ],
      }),
    );
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      ["new", "Joined on 1 Dec with no PAN on file"],
    ]);
  });
});

describe("PAY_OUTLIER", () => {
  test("statistics", () => {
    expect(isOutlier(50000, [50000, 50000, 50000])).toEqual({
      outlier: false,
      pct: 0,
    });
    expect(isOutlier(70000, [50000, 50000, 50000])).toEqual({
      outlier: true,
      pct: 40,
    });
    expect(isOutlier(59000, [50000, 50000, 50000]).outlier).toBe(false); // 18%, under the 20% rule
    expect(isOutlier(53000, [49000, 50000, 51000]).outlier).toBe(true); // σ ≈ 816, 3000 > 2σ
    expect(isOutlier(51500, [49000, 50000, 51000]).outlier).toBe(false);
  });
  test("needs three previous months; never shows amounts", async () => {
    const history = [
      sal("a", "2026-09-01", 50000),
      sal("a", "2026-12-01", 70000),
      sal("b", "2026-10-01", 50000),
      sal("b", "2026-12-01", 90000),
      sal("c", "2026-01-01", 50000),
    ];
    const flags = await payOutlier.run(ctx({ salary: history }));
    expect(flags.map((f) => [f.employeeId, f.message])).toEqual([
      [
        "a",
        "Gross for December 2026 is 40% higher than the average of the previous 3 months",
      ],
    ]);
    for (const amount of ["70000", "50000", "70,000", "50,000"])
      expect(flags[0]?.message).not.toContain(amount);
  });
  test("a drop is reported as lower", async () => {
    const flags = await payOutlier.run(
      ctx({
        salary: [sal("a", "2026-08-01", 50000), sal("a", "2026-12-01", 30000)],
      }),
    );
    expect(flags[0]?.message).toContain("40% lower");
  });
});
