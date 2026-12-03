import { inPeriod, shortDate } from "../period";
import type { PayrollCheck } from "../types";

export const unapprovedSalaryChange: PayrollCheck = {
  code: "UNAPPROVED_SALARY_CHANGE",
  severity: "critical",
  label: "Salary change not approved",
  async run({ period, db }) {
    const rows = (await db.salaryHistory()).filter(
      (s) => inPeriod(s.effectiveFrom, period) && !s.approvedBy,
    );
    const byEmployee = new Map<string, string[]>();
    for (const r of rows)
      byEmployee.set(r.employeeId, [
        ...(byEmployee.get(r.employeeId) ?? []),
        r.effectiveFrom,
      ]);
    return [...byEmployee].map(([employeeId, dates]) => ({
      employeeId,
      code: this.code,
      severity: this.severity,
      message: `Salary change effective ${dates.sort().map(shortDate).join(", ")} has no approval`,
      fixUrl: `/employees/${employeeId}#salary`,
      issueKey: `${this.code}:${employeeId}`,
    }));
  },
};
