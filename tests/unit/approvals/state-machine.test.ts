import { describe, expect, test } from "vitest";
import {
  InvalidTransition,
  LEAVE_EVENTS,
  LEAVE_STATUSES,
  TRANSITIONS,
  transition,
  type LeaveEvent,
  type LeaveStatus,
} from "@/lib/approvals/state-machine";

const ALLOWED: [LeaveStatus, LeaveEvent, LeaveStatus][] = [
  ["submitted", "auto_approve", "auto_approved"],
  ["submitted", "assign", "pending"],
  ["pending", "approve", "approved"],
  ["pending", "reject", "rejected"],
  ["pending", "escalate", "escalated"],
  ["pending", "cancel", "cancelled"],
  ["escalated", "approve", "approved"],
  ["escalated", "reject", "rejected"],
  ["escalated", "escalate", "escalated"],
  ["escalated", "cancel", "cancelled"],
];
const ctx = {
  actorId: "manager",
  requesterId: "esha",
  note: "Clashes with stock count",
};
const ctxFor = (event: LeaveEvent) =>
  event === "cancel" ? { actorId: "esha", requesterId: "esha" } : ctx;

describe("transition table", () => {
  test("the table holds exactly the allowed transitions", () => {
    const table = LEAVE_STATUSES.flatMap((s) =>
      Object.entries(TRANSITIONS[s]).map(([e, to]) => [s, e, to]),
    );
    expect(table.sort()).toEqual([...ALLOWED].sort());
  });

  test.each(ALLOWED)("%s --%s--> %s", (from, event, to) => {
    expect(transition({ status: from }, event, ctxFor(event))).toBe(to);
  });

  const allowed = new Set(ALLOWED.map(([s, e]) => `${s}:${e}`));
  const disallowed = LEAVE_STATUSES.flatMap((s) =>
    LEAVE_EVENTS.map((e) => [s, e] as const),
  ).filter(([s, e]) => !allowed.has(`${s}:${e}`));
  test("every other (status, event) pair is covered", () =>
    expect(disallowed).toHaveLength(
      LEAVE_STATUSES.length * LEAVE_EVENTS.length - ALLOWED.length,
    ));
  test.each(disallowed)("%s --%s--> throws", (from, event) => {
    expect(() => transition({ status: from }, event, ctxFor(event))).toThrow(
      InvalidTransition,
    );
  });
});

describe("guards", () => {
  test("nobody approves or rejects their own request", () => {
    expect(() =>
      transition({ status: "pending" }, "approve", {
        actorId: "esha",
        requesterId: "esha",
      }),
    ).toThrow(/own request/);
    expect(() =>
      transition({ status: "escalated" }, "reject", {
        actorId: "esha",
        requesterId: "esha",
        note: "long enough",
      }),
    ).toThrow(/own request/);
  });
  test("rejection needs a note of at least 5 characters", () => {
    expect(() =>
      transition({ status: "pending" }, "reject", { ...ctx, note: " no " }),
    ).toThrow(/at least 5/);
    expect(
      transition({ status: "pending" }, "reject", {
        ...ctx,
        note: "Busy week",
      }),
    ).toBe("rejected");
  });
  test("only the requester cancels", () => {
    expect(() =>
      transition({ status: "pending" }, "cancel", {
        actorId: "manager",
        requesterId: "esha",
      }),
    ).toThrow(/requester/);
  });
});
