import type {
  AttendanceRow,
  CheckContext,
  EmployeeInput,
  LeaveRow,
  SalaryRow,
} from "@/lib/payroll/types";

// December 2026: Tue 1 is the first working day; weekends 5–6, 12–13 …
export const PERIOD = "2026-12-01";
export const NOW = new Date("2026-12-20T06:00:00Z");

export const emp = (
  id: string,
  over: Partial<EmployeeInput> = {},
): EmployeeInput => ({
  id,
  fullName: `Person ${id.toUpperCase()}`,
  employeeCode: `E-${id}`,
  status: "active",
  dateOfJoining: "2020-01-06",
  dateOfExit: null,
  hasBank: true,
  hasIfsc: true,
  hasPan: true,
  bankAccountHash: `hash-${id}`,
  bankVerifiedAt: "2026-11-01T00:00:00Z",
  ...over,
});

/** Gross "ciphertext" for tests is just the number as text; decryptGross parses it. */
export const sal = (
  employeeId: string,
  effectiveFrom: string,
  gross: number,
  approvedBy: string | null = "hr",
): SalaryRow => ({
  employeeId,
  effectiveFrom,
  approvedBy,
  grossEnc: String(gross),
});

export function ctx(data: {
  employees?: EmployeeInput[];
  attendance?: AttendanceRow[];
  leave?: LeaveRow[];
  holidays?: string[];
  salary?: SalaryRow[];
  period?: string;
}): CheckContext {
  return {
    period: data.period ?? PERIOD,
    orgId: "org",
    now: NOW,
    decryptGross: (enc) => Number(enc),
    db: {
      employees: async () => data.employees ?? [],
      attendance: async () => data.attendance ?? [],
      approvedLeave: async () => data.leave ?? [],
      holidays: async () => data.holidays ?? [],
      salaryHistory: async () => data.salary ?? [],
    },
  };
}
