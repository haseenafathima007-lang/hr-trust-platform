/** Payroll INPUT checks (PAY-2). Nothing here computes PF, ESI, PT, TDS or net pay (ADR-004). */

export type Severity = "critical" | "warning";

export interface Flag {
  employeeId: string;
  code: string;
  severity: Severity;
  /** Plain English with specifics; never contains salary amounts or identifiers. */
  message: string;
  /** Relative page where the problem can be fixed (PAY-3). */
  fixUrl: string;
  /** Flags with the same key are one problem (e.g. two people sharing a bank account). */
  issueKey: string;
}

export interface EmployeeInput {
  id: string;
  fullName: string;
  employeeCode: string | null;
  status: string;
  dateOfJoining: string | null;
  dateOfExit: string | null;
  hasBank: boolean;
  hasIfsc: boolean;
  hasPan: boolean;
  bankAccountHash: string | null;
  bankVerifiedAt: string | null;
}

export interface AttendanceRow {
  employeeId: string;
  date: string;
  status: string;
}

export interface LeaveRow {
  employeeId: string;
  startDate: string;
  endDate: string;
  code: string;
  status: string;
}

export interface SalaryRow {
  employeeId: string;
  effectiveFrom: string;
  approvedBy: string | null;
  grossEnc: string;
}

/** Data access for checks; the service backs it with the database, tests with arrays. */
export interface PayrollData {
  employees(): Promise<EmployeeInput[]>;
  attendance(): Promise<AttendanceRow[]>;
  approvedLeave(): Promise<LeaveRow[]>;
  holidays(): Promise<string[]>;
  salaryHistory(): Promise<SalaryRow[]>;
}

export interface CheckContext {
  /** First day of the month, yyyy-mm-01. */
  period: string;
  orgId: string;
  db: PayrollData;
  /** Decrypts a gross salary ciphertext. Only PAY_OUTLIER uses it. */
  decryptGross(enc: string): number;
  now: Date;
}

export interface PayrollCheck {
  code: string;
  severity: Severity;
  label: string;
  run(ctx: CheckContext): Promise<Flag[]>;
}
