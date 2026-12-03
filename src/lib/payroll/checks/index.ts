import { absentNoLeave } from "./absent-no-leave";
import { duplicateBank } from "./duplicate-bank";
import { exitedPaidFullMonth } from "./exited-paid-full-month";
import { joinerNoDocs } from "./joiner-no-docs";
import { missingBank } from "./missing-bank";
import { payOutlier } from "./pay-outlier";
import { staleBank } from "./stale-bank";
import { unapprovedSalaryChange } from "./unapproved-salary-change";
import type { PayrollCheck } from "../types";

/** PAY-2, in spec order. */
export const ALL_CHECKS: readonly PayrollCheck[] = [
  absentNoLeave,
  missingBank,
  unapprovedSalaryChange,
  exitedPaidFullMonth,
  duplicateBank,
  staleBank,
  joinerNoDocs,
  payOutlier,
];

export const CHECK_LABELS: Record<string, string> = Object.fromEntries(
  ALL_CHECKS.map((c) => [c.code, c.label]),
);
