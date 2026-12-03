import { workingDates } from "@/lib/approvals/working-days";
import { periodEnd } from "./period";
import type { AttendanceRow, LeaveRow } from "./types";

export interface DayCounts {
  workingDays: number;
  presentDays: number;
  paidLeaveDays: number;
  lopDays: number;
}

/**
 * Attendance inputs for one employee and month (input classification only, no pay maths):
 * working days = weekdays minus holidays within the employee's active span; present = 'present'
 * (half day = 0.5); paid leave = approved non-LOP leave on working days; LOP = approved LOP leave
 * plus 'absent' working days not covered by approved leave.
 */
export function dayCounts(input: {
  period: string;
  holidays: string[];
  attendance: AttendanceRow[];
  leave: LeaveRow[];
  dateOfJoining?: string | null;
  dateOfExit?: string | null;
}): DayCounts {
  const end = periodEnd(input.period);
  const from =
    input.dateOfJoining && input.dateOfJoining > input.period
      ? input.dateOfJoining
      : input.period;
  const to =
    input.dateOfExit && input.dateOfExit < end ? input.dateOfExit : end;
  const working = workingDates(from, to, input.holidays);
  const set = new Set(working);
  const leaveOn = (d: string) =>
    input.leave.find((l) => l.startDate <= d && d <= l.endDate);
  let present = 0;
  let paid = 0;
  let lop = 0;
  for (const d of working) {
    const l = leaveOn(d);
    if (l) {
      if (l.code === "LOP") lop++;
      else paid++;
    }
  }
  for (const a of input.attendance) {
    if (!set.has(a.date)) continue;
    if (a.status === "present") present++;
    else if (a.status === "half_day") present += 0.5;
    else if (a.status === "absent" && !leaveOn(a.date)) lop++;
  }
  return {
    workingDays: working.length,
    presentDays: present,
    paidLeaveDays: paid,
    lopDays: lop,
  };
}
