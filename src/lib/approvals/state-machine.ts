/** Leave request state machine (APR-2..APR-6). The database enforces the same table in 0014. */

export type LeaveStatus =
  | "submitted"
  | "auto_approved"
  | "pending"
  | "approved"
  | "rejected"
  | "escalated"
  | "cancelled";
export type LeaveEvent =
  "auto_approve" | "assign" | "approve" | "reject" | "escalate" | "cancel";

export const TRANSITIONS: Readonly<
  Record<LeaveStatus, Partial<Record<LeaveEvent, LeaveStatus>>>
> = {
  submitted: { auto_approve: "auto_approved", assign: "pending" },
  pending: {
    approve: "approved",
    reject: "rejected",
    escalate: "escalated",
    cancel: "cancelled",
  },
  escalated: {
    approve: "approved",
    reject: "rejected",
    escalate: "escalated",
    cancel: "cancelled",
  },
  auto_approved: {},
  approved: {},
  rejected: {},
  cancelled: {},
};

export const LEAVE_STATUSES = Object.keys(TRANSITIONS) as LeaveStatus[];
export const LEAVE_EVENTS: readonly LeaveEvent[] = [
  "auto_approve",
  "assign",
  "approve",
  "reject",
  "escalate",
  "cancel",
];
export const isFinal = (s: LeaveStatus) =>
  Object.keys(TRANSITIONS[s]).length === 0;

export class InvalidTransition extends Error {
  constructor(
    public readonly from: LeaveStatus,
    public readonly event: LeaveEvent,
    reason?: string,
  ) {
    super(
      reason ??
        `Cannot ${event.replace("_", " ")} a request that is ${from.replace("_", " ")}`,
    );
    this.name = "InvalidTransition";
  }
}

export interface TransitionContext {
  actorId?: string;
  requesterId?: string;
  note?: string | null;
}

/** Returns the next state or throws InvalidTransition. Guards: nobody decides their own request,
 * only the requester cancels, rejection needs a note of ≥ 5 characters. */
export function transition(
  request: { status: LeaveStatus },
  event: LeaveEvent,
  ctx: TransitionContext = {},
): LeaveStatus {
  const next = TRANSITIONS[request.status][event];
  if (!next) throw new InvalidTransition(request.status, event);
  const self = ctx.actorId !== undefined && ctx.actorId === ctx.requesterId;
  if ((event === "approve" || event === "reject") && self)
    throw new InvalidTransition(
      request.status,
      event,
      "You cannot decide your own request",
    );
  if (event === "cancel" && ctx.actorId !== undefined && !self)
    throw new InvalidTransition(
      request.status,
      event,
      "Only the requester can cancel",
    );
  if (event === "reject" && (ctx.note ?? "").trim().length < 5)
    throw new InvalidTransition(
      request.status,
      event,
      "A reason of at least 5 characters is required",
    );
  return next;
}
