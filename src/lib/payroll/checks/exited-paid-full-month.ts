import { inPeriod, shortDate } from "../period";
import type { PayrollCheck } from "../types";

export const exitedPaidFullMonth: PayrollCheck = {
  code: "EXITED_PAID_FULL_MONTH",
  severity: "critical",
  label: "Present after exit date",
  async run({ period, db }) {
    const [employees, attendance] = await Promise.all([
      db.employees(),
      db.attendance(),
    ]);
    const flags = [];
    for (const e of employees) {
      if (!e.dateOfExit || !inPeriod(e.dateOfExit, period)) continue;
      const after = attendance
        .filter(
          (a) =>
            a.employeeId === e.id &&
            a.status === "present" &&
            a.date > (e.dateOfExit as string),
        )
        .map((a) => a.date)
        .sort();
      if (after.length === 0) continue;
      const shown =
        after.slice(0, 3).map(shortDate).join(", ") +
        (after.length > 3 ? ` and ${after.length - 3} more` : "");
      flags.push({
        employeeId: e.id,
        code: this.code,
        severity: this.severity,
        message: `Exited on ${shortDate(e.dateOfExit)} but marked present on ${shown}`,
        fixUrl: `/leave?employee=${e.id}`,
        issueKey: `${this.code}:${e.id}`,
      });
    }
    return flags;
  },
};
