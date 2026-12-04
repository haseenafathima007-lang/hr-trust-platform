import Link from "next/link";
import { PostButton } from "@/components/employees/ActionButtons";
import { PageHeader } from "@/components/ingest/ui";
import { pageEmployeeContext } from "@/lib/employees/context";
import { listChangeRequests } from "@/lib/employees/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Change requests" };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export default async function ChangeRequestsPage() {
  const ctx = await pageEmployeeContext(["hr", "admin"]);
  const requests = await listChangeRequests(ctx);
  return (
    <main>
      <PageHeader
        title="Change requests"
        description="Sensitive changes from employees. Nothing changes until you approve."
      />
      {requests.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No pending change requests.
        </p>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li
              key={r.id}
              className="rounded-lg border border-slate-200 bg-white p-4"
            >
              <p className="font-medium">
                <Link href={`/employees/${r.employeeId}`} className="underline">
                  {r.employeeName}
                </Link>{" "}
                wants to change their {r.label}
              </p>
              <p className="mt-1 text-sm">
                Current:{" "}
                <span className="font-mono">{r.current ?? "not on file"}</span>{" "}
                → New: <span className="font-mono">{r.requested ?? "—"}</span>
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {r.requestedVia === "nudge"
                  ? "From a nudge link"
                  : "From the employee's profile"}{" "}
                · {dateFormat.format(new Date(r.createdAt))}
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <PostButton
                  url={`/api/change-requests/${r.id}/decide`}
                  body={{ decision: "approved" }}
                  label="Approve"
                  busyLabel="Approving…"
                />
                <PostButton
                  url={`/api/change-requests/${r.id}/decide`}
                  body={{ decision: "rejected" }}
                  label="Reject"
                  busyLabel="Rejecting…"
                  variant="danger"
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
