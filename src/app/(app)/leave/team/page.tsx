import Link from "next/link";
import { DecisionControls } from "@/components/leave/DecisionControls";
import { StatusChip } from "@/components/leave/StatusChip";
import { PageHeader } from "@/components/ingest/ui";
import { formatDate, formatRange, plural } from "@/lib/approvals/format";
import { myPendingApprovals, onLeaveThisWeek } from "@/lib/approvals/service";
import { pageEmployeeContext } from "@/lib/employees/context";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Team approvals" };

export default async function TeamLeavePage() {
  const ctx = await pageEmployeeContext(["manager", "hr", "admin"]);
  const [pending, away] = await Promise.all([
    myPendingApprovals(ctx),
    onLeaveThisWeek(ctx),
  ]);
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href="/leave"
          className="inline-flex min-h-11 items-center underline"
        >
          ← Leave
        </Link>
      </p>
      <PageHeader
        title="Team approvals"
        description="Requests waiting for you, and who is away this week."
      />
      <section aria-labelledby="pending-heading">
        <h2 id="pending-heading" className="mb-3 text-lg font-semibold">
          Waiting for you ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-6">
            Nothing waiting for you.
          </p>
        ) : (
          <ul className="space-y-3">
            {pending.map((r) => (
              <li
                key={r.id}
                className="rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/leave/${r.id}`}
                    className="font-medium underline"
                  >
                    {r.employee_name}: {r.leave_type}
                  </Link>
                  <StatusChip status={r.status} />
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {formatRange(r.start_date, r.end_date)} ·{" "}
                  {plural(Number(r.days), "working day")}
                  {r.reason ? ` · “${r.reason}”` : ""}
                </p>
                <DecisionControls
                  requestId={r.id}
                  employeeName={r.employee_name}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="away-heading" className="mt-8">
        <h2 id="away-heading" className="mb-3 text-lg font-semibold">
          Who’s on leave this week ({formatDate(away.week.start)} –{" "}
          {formatDate(away.week.end)})
        </h2>
        {away.requests.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-6">
            Nobody you manage is on leave this week.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {away.requests.map((r) => (
              <li key={r.id} className="p-3">
                <span className="font-medium">{r.employeeName}</span>
                <span className="text-sm text-slate-600">
                  {" "}
                  · {r.leaveType}, {formatRange(r.start_date, r.end_date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
