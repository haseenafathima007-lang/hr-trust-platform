import { activeInPeriod } from "../period";
import type { PayrollCheck } from "../types";

export const duplicateBank: PayrollCheck = {
  code: "DUPLICATE_BANK",
  severity: "critical",
  label: "Bank account shared with another employee",
  async run({ period, db }) {
    const groups = new Map<string, { id: string; fullName: string }[]>();
    for (const e of await db.employees()) {
      if (!e.bankAccountHash || !activeInPeriod(e, period)) continue;
      groups.set(e.bankAccountHash, [
        ...(groups.get(e.bankAccountHash) ?? []),
        e,
      ]);
    }
    const flags = [];
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const key = `${this.code}:${members
        .map((m) => m.id)
        .sort()
        .join("+")}`;
      for (const m of members) {
        const others = members
          .filter((o) => o.id !== m.id)
          .map((o) => o.fullName);
        flags.push({
          employeeId: m.id,
          code: this.code,
          severity: this.severity,
          message: `Shares a bank account with ${others.join(", ")}`,
          fixUrl: `/employees/${m.id}#bank`,
          issueKey: key,
        });
      }
    }
    return flags;
  },
};
