import { DECAY_DAYS, fieldFreshness } from "@/lib/freshness/score";
import { activeInPeriod } from "../period";
import type { PayrollCheck } from "../types";

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

export const staleBank: PayrollCheck = {
  code: "STALE_BANK",
  severity: "warning",
  label: "Bank details not verified recently",
  async run({ period, db, now }) {
    return (await db.employees())
      .filter(
        (e) =>
          activeInPeriod(e, period) &&
          e.hasBank &&
          fieldFreshness(e.bankVerifiedAt, now, "bank_account") < 1,
      )
      .map((e) => ({
        employeeId: e.id,
        code: this.code,
        severity: this.severity,
        message: e.bankVerifiedAt
          ? `Bank details last verified ${dateFmt.format(new Date(e.bankVerifiedAt))} (over ${DECAY_DAYS.bank_account} days ago)`
          : "Bank details have never been verified",
        fixUrl: `/employees/${e.id}#bank`,
        issueKey: `${this.code}:${e.id}`,
      }));
  },
};
