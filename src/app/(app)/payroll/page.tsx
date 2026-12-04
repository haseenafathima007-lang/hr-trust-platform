import Link from "next/link";
import { RunCheckForm } from "@/components/payroll/RunCheckForm";
import { PageHeader } from "@/components/ingest/ui";
import { istToday } from "@/lib/approvals/dates";
import { formatIst } from "@/lib/approvals/format";
import { pageEmployeeContext } from "@/lib/employees/context";
import { monthLabel } from "@/lib/payroll/period";
import { listChecks } from "@/lib/payroll/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Payroll inputs" };

export default async function PayrollPage() {
  const ctx = await pageEmployeeContext(["payroll", "hr", "admin"]);
  const checks = await listChecks(ctx);
  return (
    <main>
      <PageHeader
        title="Payroll inputs"
        description="Check attendance, bank details and salary changes before you export payroll inputs. We never calculate PF, ESI, PT, TDS or net pay."
      />
      <RunCheckForm defaultPeriod={istToday().slice(0, 7)} />
      <h2 className="mt-8 mb-3 text-lg font-semibold">Checks</h2>
      {checks.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No checks yet.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {checks.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div>
                <Link
                  href={`/payroll/checks/${c.id}`}
                  className="font-medium underline"
                >
                  {monthLabel(c.period)}
                </Link>
                <p className="text-sm text-slate-600">
                  Run {formatIst(c.created_at)}
                </p>
              </div>
              <span className="text-sm">
                {c.status !== "done" ? (
                  "Did not finish"
                ) : c.stats && c.stats.critical_issues > 0 ? (
                  <span className="font-medium text-red-800">
                    <span aria-hidden="true">✕ </span>
                    {c.stats.critical_issues} critical · {c.stats.warning}{" "}
                    warnings
                  </span>
                ) : (
                  <span className="font-medium text-emerald-800">
                    <span aria-hidden="true">✓ </span>No critical issues ·{" "}
                    {c.stats?.warning ?? 0} warnings
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
