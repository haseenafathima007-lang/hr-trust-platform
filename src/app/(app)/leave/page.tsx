import Link from "next/link";
import { LeaveForm } from "@/components/leave/LeaveForm";
import { StatusChip } from "@/components/leave/StatusChip";
import { PageHeader } from "@/components/ingest/ui";
import { istToday } from "@/lib/approvals/dates";
import { formatDate, formatRange, plural } from "@/lib/approvals/format";
import { leaveFor, leaveFormData, listLeave } from "@/lib/approvals/service";
import { z } from "zod";
import { pageEmployeeContext } from "@/lib/employees/context";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Leave" };

export default async function LeavePage({
  searchParams,
}: {
  searchParams: Promise<{ employee?: string }>;
}) {
  const ctx = await pageEmployeeContext();
  // Payroll "Fix" links land here with ?employee=…; RLS decides whether the caller may see them.
  const requested = z.uuid().safeParse((await searchParams).employee);
  const [form, mine, other] = await Promise.all([
    leaveFormData(ctx),
    listLeave(ctx, "mine"),
    requested.success && requested.data !== ctx.employeeId
      ? leaveFor(ctx, requested.data).catch(() => null)
      : Promise.resolve(null),
  ]);
  const approver = ["manager", "hr", "admin"].includes(ctx.role);
  return (
    <main>
      <PageHeader
        title="Leave"
        action={
          <div className="flex flex-wrap gap-4">
            {approver ? (
              <>
                <Link
                  href="/leave/team"
                  className="inline-flex min-h-11 items-center underline"
                >
                  Team approvals
                </Link>
                <Link
                  href="/leave/delegations"
                  className="inline-flex min-h-11 items-center underline"
                >
                  Delegations
                </Link>
              </>
            ) : null}
            {ctx.role === "hr" || ctx.role === "admin" ? (
              <Link
                href="/policies"
                className="inline-flex min-h-11 items-center underline"
              >
                Policies
              </Link>
            ) : null}
          </div>
        }
      />
      {other ? (
        <section
          aria-labelledby="other-heading"
          className="mb-8 rounded-lg border border-amber-300 bg-amber-50 p-4"
        >
          <h2 id="other-heading" className="text-lg font-semibold">
            Leave and attendance: {other.name}
          </h2>
          <p className="mt-2">
            {other.absences.length
              ? `Marked absent this month on ${other.absences.map(formatDate).join(", ")}.`
              : "No absences recorded this month."}{" "}
            Record approved leave for those days, or correct the attendance,
            then run the pre-payroll check again.
          </p>
          <ul className="mt-3 space-y-1 text-sm">
            {other.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/leave/${r.id}`} className="underline">
                  {r.leaveType}: {formatRange(r.start_date, r.end_date)}
                </Link>
                <StatusChip status={r.status} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <LeaveForm
        types={form.types}
        balances={form.balances}
        holidays={form.holidays}
        today={istToday()}
      />
      <section aria-labelledby="my-requests" className="mt-8">
        <h2 id="my-requests" className="mb-3 text-lg font-semibold">
          My requests
        </h2>
        {mine.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-6">
            No leave requests yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {mine.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/leave/${r.id}`}
                    className="font-medium underline"
                  >
                    {r.leaveType}: {formatRange(r.start_date, r.end_date)}
                  </Link>
                  <p className="text-sm text-slate-600">
                    {plural(Number(r.days), "working day")}
                  </p>
                </div>
                <StatusChip status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
