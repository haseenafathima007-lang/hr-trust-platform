import Link from "next/link";
import { notFound } from "next/navigation";
import { PostButton } from "@/components/employees/ActionButtons";
import { StatusChip } from "@/components/leave/StatusChip";
import { formatIst, formatRange, plural } from "@/lib/approvals/format";
import { getLeave, type TimelineEntry } from "@/lib/approvals/service";
import { pageEmployeeContext } from "@/lib/employees/context";
import { AppError } from "@/lib/http";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Leave request" };

const VIA: Record<string, string> = {
  manager: "manager",
  delegate: "delegate",
  hr: "HR",
};

function describe(t: TimelineEntry): string {
  const d = t.detail;
  switch (t.action) {
    case "leave_submitted":
      return `Submitted by ${t.actorName ?? "the employee"}`;
    case "leave_assigned":
      return `Assigned to ${t.approverName ?? "an approver"}${d.via ? ` (${VIA[String(d.via)] ?? d.via})` : ""}`;
    case "leave_auto_approved":
      return `Auto-approved by rule “${String(d.rule_name ?? "policy")}”`;
    case "leave_reminded":
      return `Reminder sent to ${t.approverName ?? "the approver"}`;
    case "leave_escalated":
      return `Escalated to ${t.approverName ?? "the next approver"} (level ${String(d.level ?? "")})`;
    case "leave_approved":
      return `Approved by ${t.actorName ?? "the approver"}`;
    case "leave_rejected":
      return `Rejected by ${t.actorName ?? "the approver"}${d.note ? `: “${String(d.note)}”` : ""}`;
    case "leave_cancelled":
      return `Cancelled by ${t.actorName ?? "the employee"}`;
    default:
      return t.action;
  }
}

export default async function LeaveDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageEmployeeContext();
  const { id } = await params;
  const { request, timeline, currentApproverName } = await getLeave(
    ctx,
    id,
  ).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e && typeof e === "object" && "issues" in e) notFound();
    throw e;
  });
  const mine = request.employee_id === ctx.employeeId;
  const open = request.status === "pending" || request.status === "escalated";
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
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {request.leaveType}:{" "}
            {formatRange(request.start_date, request.end_date)}
          </h1>
          <p className="mt-1 text-slate-600">
            {mine ? "" : `${request.employeeName ?? "Employee"} · `}
            {plural(Number(request.days), "working day")}
            {request.reason ? ` · “${request.reason}”` : ""}
          </p>
        </div>
        <StatusChip status={request.status} />
      </div>
      {open && currentApproverName ? (
        <p className="mb-4 rounded-md bg-amber-50 p-3">
          Waiting for <strong>{currentApproverName}</strong>.
        </p>
      ) : null}
      {mine && open ? (
        <div className="mb-6">
          <PostButton
            url={`/api/leave/${request.id}/cancel`}
            body={{}}
            label="Cancel request"
            busyLabel="Cancelling…"
            variant="danger"
          />
        </div>
      ) : null}
      <section aria-labelledby="timeline-heading">
        <h2 id="timeline-heading" className="mb-3 text-lg font-semibold">
          Timeline
        </h2>
        <ol className="space-y-0 border-l-2 border-slate-300 pl-5">
          {timeline.map((t, i) => (
            <li key={i} className="relative pb-5 last:pb-0">
              <span
                aria-hidden="true"
                className="absolute top-1.5 -left-[1.6rem] size-3 rounded-full bg-slate-500"
              />
              <p className="font-medium">{describe(t)}</p>
              <p className="text-sm text-slate-600">
                <time dateTime={t.at}>{formatIst(t.at)}</time>
              </p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
