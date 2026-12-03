import { activeInPeriod } from "../period";
import type { PayrollCheck } from "../types";

export const missingBank: PayrollCheck = {
  code: "MISSING_BANK",
  severity: "critical",
  label: "Missing bank details",
  async run({ period, db }) {
    return (await db.employees())
      .filter((e) => activeInPeriod(e, period) && (!e.hasBank || !e.hasIfsc))
      .map((e) => ({
        employeeId: e.id,
        code: this.code,
        severity: this.severity,
        message:
          !e.hasBank && !e.hasIfsc
            ? "No bank account or IFSC on file"
            : !e.hasBank
              ? "No bank account on file"
              : "No IFSC on file",
        fixUrl: `/employees/${e.id}#bank`,
        issueKey: `${this.code}:${e.id}`,
      }));
  },
};
