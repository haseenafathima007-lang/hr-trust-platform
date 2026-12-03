import { workingDates } from "@/lib/approvals/working-days";
import { periodEnd, shortDate } from "../period";
import type { PayrollCheck } from "../types";

/** Runs of consecutive working days, e.g. "12 Mar and 13 Mar", "2–4 Mar, 9 Mar". */
export function describeDays(days: string[], working: string[]): string {
  const idx = (d: string) => working.indexOf(d);
  const runs: string[][] = [];
  for (const d of [...days].sort()) {
    const last = runs.at(-1);
    if (last && idx(d) === idx(last.at(-1) as string) + 1) last.push(d);
    else runs.push([d]);
  }
  return runs
    .map((r) =>
      r.length === 1
        ? shortDate(r[0] as string)
        : r.length === 2
          ? `${shortDate(r[0] as string)} and ${shortDate(r[1] as string)}`
          : `${shortDate(r[0] as string)}–${shortDate(r.at(-1) as string)}`,
    )
    .join(", ");
}

export const absentNoLeave: PayrollCheck = {
  code: "ABSENT_NO_LEAVE",
  severity: "critical",
  label: "Absent without approved leave",
  async run({ period, db }) {
    const [attendance, leave, holidays] = await Promise.all([
      db.attendance(),
      db.approvedLeave(),
      db.holidays(),
    ]);
    const working = workingDates(period, periodEnd(period), holidays);
    const workingSet = new Set(working);
    const covered = (employeeId: string, date: string) =>
      leave.some(
        (l) =>
          l.employeeId === employeeId &&
          l.startDate <= date &&
          date <= l.endDate,
      );
    const byEmployee = new Map<string, string[]>();
    for (const a of attendance) {
      if (
        a.status !== "absent" ||
        !workingSet.has(a.date) ||
        covered(a.employeeId, a.date)
      )
        continue;
      byEmployee.set(a.employeeId, [
        ...(byEmployee.get(a.employeeId) ?? []),
        a.date,
      ]);
    }
    return [...byEmployee].map(([employeeId, days]) => ({
      employeeId,
      code: this.code,
      severity: this.severity,
      message: `Absent on ${describeDays(days, working)} with no approved leave`,
      fixUrl: `/leave?employee=${employeeId}`,
      issueKey: `${this.code}:${employeeId}`,
    }));
  },
};
