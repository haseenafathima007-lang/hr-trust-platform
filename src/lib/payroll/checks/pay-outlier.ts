import { monthLabel, periodEnd, shiftMonth } from "../period";
import type { PayrollCheck, SalaryRow } from "../types";

/** Gross in force for a month: the latest record effective on or before the month's last day. */
export function grossForMonth(
  rows: SalaryRow[],
  month: string,
): SalaryRow | null {
  const end = periodEnd(month);
  return (
    rows
      .filter((r) => r.effectiveFrom <= end)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .at(-1) ?? null
  );
}

/** Outlier test: |gross − mean| > 2σ of the previous 3 months; if σ = 0, more than 20% from the mean. */
export function isOutlier(
  current: number,
  previous: number[],
): { outlier: boolean; pct: number } {
  const mean = previous.reduce((a, b) => a + b, 0) / previous.length;
  const sd = Math.sqrt(
    previous.reduce((a, b) => a + (b - mean) ** 2, 0) / previous.length,
  );
  const pct = mean === 0 ? 0 : Math.round(((current - mean) / mean) * 100);
  const outlier =
    sd === 0
      ? mean !== 0 && Math.abs(current - mean) / mean > 0.2
      : Math.abs(current - mean) > 2 * sd;
  return { outlier, pct };
}

export const payOutlier: PayrollCheck = {
  code: "PAY_OUTLIER",
  severity: "warning",
  label: "Unusual gross pay",
  async run({ period, db, decryptGross }) {
    const history = await db.salaryHistory();
    const byEmployee = new Map<string, SalaryRow[]>();
    for (const r of history)
      byEmployee.set(r.employeeId, [
        ...(byEmployee.get(r.employeeId) ?? []),
        r,
      ]);
    const prevMonths = [
      shiftMonth(period, -1),
      shiftMonth(period, -2),
      shiftMonth(period, -3),
    ];
    const flags = [];
    for (const [employeeId, rows] of byEmployee) {
      // Needs salary records covering each of the previous 3 months.
      const prev = prevMonths.map((m) => grossForMonth(rows, m));
      const current = grossForMonth(rows, period);
      if (!current || prev.some((p) => !p)) continue;
      const result = isOutlier(
        decryptGross(current.grossEnc),
        prev.map((p) => decryptGross((p as SalaryRow).grossEnc)),
      );
      if (!result.outlier) continue;
      flags.push({
        employeeId,
        code: this.code,
        severity: this.severity,
        // Direction and percentage only: no salary amounts in flag text.
        message: `Gross for ${monthLabel(period)} is ${Math.abs(result.pct)}% ${result.pct >= 0 ? "higher" : "lower"} than the average of the previous 3 months`,
        fixUrl: `/employees/${employeeId}#salary`,
        issueKey: `${this.code}:${employeeId}`,
      });
    }
    return flags;
  },
};
