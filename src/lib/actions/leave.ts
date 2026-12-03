import "server-only";
import { createAdminClient } from "@/lib/db/admin";
import { publicEnv } from "@/lib/env";
import { notifyEmployee } from "@/lib/notify/recipients";
import { issueToken } from "./tokens";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export const formatLeaveDates = (start: string, end: string) =>
  start === end
    ? dateFormat.format(new Date(start))
    : `${dateFormat.format(new Date(start))} – ${dateFormat.format(new Date(end))}`;

export interface LeaveSummary {
  id: string;
  orgId: string;
  status: string;
  employeeId: string;
  employeeName: string;
  firstName: string;
  approverId: string | null;
  leaveTypeId: string;
  leaveCode: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
}

export async function loadLeaveSummary(
  requestId: string,
): Promise<LeaveSummary | null> {
  const admin = createAdminClient();
  const { data: r, error } = await admin
    .from("leave_requests")
    .select(
      "id,org_id,status,employee_id,current_approver_id,leave_type_id,start_date,end_date,days,reason",
    )
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw new Error("Leave lookup failed");
  if (!r) return null;
  const [emp, type] = await Promise.all([
    admin
      .from("employees")
      .select("full_name")
      .eq("id", r.employee_id)
      .single(),
    admin
      .from("leave_types")
      .select("code,name")
      .eq("id", r.leave_type_id)
      .single(),
  ]);
  if (emp.error || type.error) throw new Error("Leave lookup failed");
  return {
    id: r.id,
    orgId: r.org_id,
    status: r.status,
    employeeId: r.employee_id,
    employeeName: emp.data.full_name,
    firstName: emp.data.full_name.split(/\s+/)[0] ?? emp.data.full_name,
    approverId: r.current_approver_id,
    leaveTypeId: r.leave_type_id,
    leaveCode: type.data.code,
    leaveType: type.data.name,
    startDate: r.start_date,
    endDate: r.end_date,
    days: Number(r.days),
    reason: r.reason,
  };
}

/**
 * APR-4: issues a fresh approve + reject pair (single-use, 72 h, bound to the approver) and sends
 * both links. Used on submission and after each escalation (the job revokes the old pair first).
 */
export async function sendApprovalLinks(
  requestId: string,
  kind: "new" | "escalated" = "new",
) {
  const leave = await loadLeaveSummary(requestId);
  if (
    !leave ||
    !leave.approverId ||
    !["pending", "escalated"].includes(leave.status)
  )
    return null;
  const common = {
    orgId: leave.orgId,
    subjectId: leave.id,
    recipientEmployeeId: leave.approverId,
  };
  const approve = await issueToken({ ...common, purpose: "approve" });
  const reject = await issueToken({ ...common, purpose: "reject" });
  const what = `${leave.leaveType}, ${leave.days} working day${leave.days === 1 ? "" : "s"} (${formatLeaveDates(leave.startDate, leave.endDate)})`;
  await notifyEmployee(leave.orgId, leave.approverId, {
    subject: `${kind === "escalated" ? "Escalated: " : ""}Leave request from ${leave.employeeName}`,
    body:
      `${kind === "escalated" ? "This request was escalated to you because it was not decided in time. " : ""}` +
      `${leave.employeeName} asked for ${what}. Approve: ${approve.url} Reject: ${reject.url} Links work once and expire in 72 hours.`,
    linkUrl: approve.url,
  });
  return { approveId: approve.id, rejectId: reject.id };
}

/** APR-5 reminder. Per ADR-009 it carries no links: the original links still work. */
export async function sendReminder(requestId: string) {
  const leave = await loadLeaveSummary(requestId);
  if (!leave?.approverId) return;
  await notifyEmployee(leave.orgId, leave.approverId, {
    subject: `Reminder: leave request from ${leave.employeeName}`,
    body: `${leave.employeeName}'s ${leave.leaveType} request (${formatLeaveDates(leave.startDate, leave.endDate)}) is still waiting for your decision. Use the Approve or Reject link in the earlier message, or sign in: ${publicEnv.NEXT_PUBLIC_APP_URL}/leave/team`,
    linkUrl: `${publicEnv.NEXT_PUBLIC_APP_URL}/leave/team`,
  });
}

/** Tells the employee about a decision or escalation. No sensitive values. */
export async function notifyRequester(
  requestId: string,
  message: (l: LeaveSummary) => { subject: string; body: string },
) {
  const leave = await loadLeaveSummary(requestId);
  if (!leave) return;
  await notifyEmployee(leave.orgId, leave.employeeId, {
    ...message(leave),
    linkUrl: `${publicEnv.NEXT_PUBLIC_APP_URL}/leave/${leave.id}`,
  });
}
