/** PRV-5 retention settings and dates. Pure functions (unit-tested). */
import { z } from "zod";

/** organizations.settings.retention; PRODUCT_SPEC §4.5 defaults: 1 year personal, 8 years payroll. */
export const RetentionSchema = z
  .object({
    personalYears: z.number().int().min(0).max(50).default(1),
    payrollYears: z.number().int().min(0).max(50).default(8),
  })
  .default({ personalYears: 1, payrollYears: 8 });
export type Retention = z.infer<typeof RetentionSchema>;

/** Reads retention from organization settings; missing or invalid values fall back to the defaults. */
export function retentionFrom(settings: unknown): Retention {
  const raw =
    settings && typeof settings === "object" && "retention" in settings
      ? (settings as { retention: unknown }).retention
      : undefined;
  const parsed = RetentionSchema.safeParse(raw ?? undefined);
  return parsed.success ? parsed.data : RetentionSchema.parse(undefined);
}

/** Adds whole years to an ISO date; 29 Feb falls back to 28 Feb in non-leap years. */
export function addYears(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

/** Personal data is anonymized after `personalYears`; payroll-linked records are kept for `payrollYears`. */
export function retentionDates(exitDate: string, retention: Retention) {
  return {
    anonymizeAfter: addYears(exitDate, retention.personalYears),
    payrollRetainUntil: addYears(exitDate, retention.payrollYears),
  };
}

export const yearsText = (n: number) => `${n} year${n === 1 ? "" : "s"}`;
