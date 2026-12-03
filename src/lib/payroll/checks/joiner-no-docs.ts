import { inPeriod, shortDate } from "../period";
import type { PayrollCheck } from "../types";

export const joinerNoDocs: PayrollCheck = {
  code: "JOINER_NO_DOCS",
  severity: "warning",
  label: "New joiner without PAN",
  async run({ period, db }) {
    return (await db.employees())
      .filter((e) => inPeriod(e.dateOfJoining, period) && !e.hasPan)
      .map((e) => ({
        employeeId: e.id,
        code: this.code,
        severity: this.severity,
        message: `Joined on ${shortDate(e.dateOfJoining as string)} with no PAN on file`,
        fixUrl: `/employees/${e.id}#bank`,
        issueKey: `${this.code}:${e.id}`,
      }));
  },
};
