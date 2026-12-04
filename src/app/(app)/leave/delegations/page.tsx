import Link from "next/link";
import { DelegationForm } from "@/components/leave/DelegationForm";
import { PageHeader } from "@/components/ingest/ui";
import { istToday } from "@/lib/approvals/dates";
import { formatRange } from "@/lib/approvals/format";
import { delegateCandidates, listDelegations } from "@/lib/approvals/service";
import { pageEmployeeContext } from "@/lib/employees/context";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Delegations" };

export default async function DelegationsPage() {
  const ctx = await pageEmployeeContext(["manager", "hr", "admin"]);
  const [delegations, colleagues] = await Promise.all([
    listDelegations(ctx),
    delegateCandidates(ctx),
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
        title="Delegations"
        description="While you are away, leave requests from your team go to your delegate."
      />
      <DelegationForm colleagues={colleagues} today={istToday()} />
      <h2 className="mt-8 mb-3 text-lg font-semibold">
        Current and past delegations
      </h2>
      {delegations.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No delegations.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {delegations.map((d) => (
            <li key={d.id} className="p-3">
              {d.approver_id === ctx.employeeId ? (
                <>
                  To <strong>{d.delegateName}</strong>
                </>
              ) : (
                <>
                  From <strong>{d.approverName}</strong> to you
                </>
              )}
              <span className="text-sm text-slate-600">
                {" "}
                · {formatRange(d.start_date, d.end_date)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
