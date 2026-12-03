import Link from "next/link";
import { LeaveForm } from "@/components/leave/LeaveForm";
import { StatusChip } from "@/components/leave/StatusChip";
import { PageHeader } from "@/components/ingest/ui";
import { istToday } from "@/lib/approvals/dates";
import { formatRange, plural } from "@/lib/approvals/format";
import { leaveFormData, listLeave } from "@/lib/approvals/service";
import { pageEmployeeContext } from "@/lib/employees/context";

export default async function LeavePage() {
  const ctx = await pageEmployeeContext();
  const [form, mine] = await Promise.all([
    leaveFormData(ctx),
    listLeave(ctx, "mine"),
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
                <Link href="/leave/team" className="underline">
                  Team approvals
                </Link>
                <Link href="/leave/delegations" className="underline">
                  Delegations
                </Link>
              </>
            ) : null}
            {ctx.role === "hr" || ctx.role === "admin" ? (
              <Link href="/policies" className="underline">
                Policies
              </Link>
            ) : null}
          </div>
        }
      />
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
