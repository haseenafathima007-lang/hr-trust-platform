import { describe, expect, test } from "vitest";
import { accessFieldLabel } from "@/lib/privacy/labels";
import {
  addYears,
  retentionDates,
  retentionFrom,
} from "@/lib/privacy/retention";

describe("retention (PRV-5)", () => {
  test("reads org settings, with the spec defaults (1 year personal, 8 years payroll)", () => {
    expect(
      retentionFrom({ retention: { personalYears: 2, payrollYears: 7 } }),
    ).toEqual({
      personalYears: 2,
      payrollYears: 7,
    });
    expect(retentionFrom({})).toEqual({ personalYears: 1, payrollYears: 8 });
    expect(retentionFrom(null)).toEqual({ personalYears: 1, payrollYears: 8 });
    expect(retentionFrom({ retention: { personalYears: 3 } })).toEqual({
      personalYears: 3,
      payrollYears: 8,
    });
    // Invalid values never shorten retention to something surprising: fall back to defaults.
    expect(retentionFrom({ retention: { personalYears: -1 } })).toEqual({
      personalYears: 1,
      payrollYears: 8,
    });
  });
  test("dates: exit + personal years, exit + payroll years; 29 Feb rolls back", () => {
    expect(
      retentionDates("2026-12-31", { personalYears: 1, payrollYears: 8 }),
    ).toEqual({
      anonymizeAfter: "2027-12-31",
      payrollRetainUntil: "2034-12-31",
    });
    expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
    expect(addYears("2028-02-29", 4)).toBe("2032-02-29");
    expect(addYears("2026-05-10", 0)).toBe("2026-05-10");
  });
});

describe("access log field labels", () => {
  test("known, special and bulk field names", () => {
    expect(accessFieldLabel("gross")).toBe("Salary");
    expect(accessFieldLabel("pan")).toBe("PAN");
    expect(accessFieldLabel("*masked*")).toBe(
      "Masked PAN, Aadhaar and bank account",
    );
    expect(accessFieldLabel("bank_account,pan,gross")).toBe(
      "Bank account, PAN and salary (payroll export)",
    );
    expect(accessFieldLabel("pan,aadhaar")).toBe("PAN and Aadhaar");
    expect(accessFieldLabel("profile")).toBe("Profile (contact details)");
    expect(accessFieldLabel("private_details")).toBe(
      "Date of birth, address and emergency contact",
    );
    expect(accessFieldLabel(null)).toBe("Record");
  });
});
