import { describe, expect, test } from "vitest";
import { escalationTarget, resolveApprover } from "@/lib/approvals/routing";
import { slaStatus } from "@/lib/approvals/sla";
import { median } from "@/lib/approvals/metrics";

const delegation = {
  approverId: "manoj",
  delegateId: "nimbus6",
  startDate: "2026-12-01",
  endDate: "2026-12-10",
};

describe("resolveApprover (APR-3)", () => {
  test("manager by default", () => {
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-15",
        [delegation],
        ["hari"],
      ),
    ).toEqual({ approverId: "manoj", via: "manager" });
  });
  test("the manager's active delegate on that date", () => {
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-01",
        [delegation],
        ["hari"],
      ),
    ).toEqual({ approverId: "nimbus6", via: "delegate" });
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-10",
        [delegation],
        ["hari"],
      ).via,
    ).toBe("delegate");
  });
  test("a delegate is never the requester themselves", () => {
    expect(
      resolveApprover(
        { id: "nimbus6", managerId: "manoj" },
        "2026-12-05",
        [delegation],
        ["hari"],
      ),
    ).toEqual({ approverId: "manoj", via: "manager" });
  });
  test("HR when there is no manager, or the record says you manage yourself", () => {
    expect(
      resolveApprover(
        { id: "manoj", managerId: null },
        "2026-12-05",
        [],
        ["hari", "asha"],
      ),
    ).toEqual({ approverId: "asha", via: "hr" });
    expect(
      resolveApprover(
        { id: "esha", managerId: "esha" },
        "2026-12-05",
        [],
        ["hari"],
      ),
    ).toEqual({ approverId: "hari", via: "hr" });
    expect(
      resolveApprover(
        { id: "hari", managerId: null },
        "2026-12-05",
        [],
        ["hari"],
      ),
    ).toEqual({ approverId: null, via: "hr" });
  });
  test("a manager or delegate who has left is skipped (PRV-5)", () => {
    const left = (gone: string[]) => (id: string) => !gone.includes(id);
    // Delegate left: back to the manager.
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-01",
        [delegation],
        ["hari"],
        left(["nimbus6"]),
      ),
    ).toEqual({ approverId: "manoj", via: "manager" });
    // Manager left, no delegate that day: HR.
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-15",
        [delegation],
        ["hari"],
        left(["manoj"]),
      ),
    ).toEqual({ approverId: "hari", via: "hr" });
    // Manager left but their active delegate still covers that day.
    expect(
      resolveApprover(
        { id: "esha", managerId: "manoj" },
        "2026-12-01",
        [delegation],
        ["hari"],
        left(["manoj"]),
      ).via,
    ).toBe("delegate");
  });
});

describe("escalationTarget (APR-5)", () => {
  const managerOf = new Map<string, string | null>([
    ["esha", "manoj"],
    ["manoj", "ravi"],
    ["ravi", null],
    ["nimbus6", "manoj"],
  ]);
  test("the approver's manager, else HR", () => {
    expect(escalationTarget("manoj", "esha", managerOf, ["hari"])).toBe("ravi");
    expect(escalationTarget("ravi", "esha", managerOf, ["hari"])).toBe("hari");
  });
  test("skips a level instead of escalating to the requester", () => {
    // Delegate nimbus6 holds Manoj's request; nimbus6's manager is Manoj, the requester.
    expect(escalationTarget("nimbus6", "manoj", managerOf, ["hari"])).toBe(
      "ravi",
    );
  });
  test("never returns the requester or the current approver, even from HR", () => {
    expect(
      escalationTarget("hari", "esha", new Map([["hari", null]]), ["hari"]),
    ).toBeNull();
    expect(escalationTarget("x", "hari", new Map(), ["hari"])).toBeNull();
  });
});

describe("slaStatus (APR-5)", () => {
  const at = new Date("2026-12-07T09:00:00Z");
  const after = (h: number) => new Date(at.getTime() + h * 3_600_000);
  test.each<[number, string | null, string]>([
    [23.9, null, "none"],
    [24, null, "remind"],
    [30, "2026-12-08T09:00:00Z", "none"],
    [47.9, null, "remind"],
    [48, null, "escalate"],
    [48, "2026-12-08T09:00:00Z", "escalate"],
  ])("%s h, reminder %s → %s", (h, reminder, expected) =>
    expect(
      slaStatus(after(h), { assignedAt: at, reminderSentAt: reminder }, 1),
    ).toBe(expected),
  );

  test("APPROVAL_SLA_SCALE 1440 turns hours into minutes", () => {
    const min = (m: number) => new Date(at.getTime() + m * 60_000);
    expect(
      slaStatus(min(0.9), { assignedAt: at, reminderSentAt: null }, 1440),
    ).toBe("none");
    expect(
      slaStatus(min(1), { assignedAt: at, reminderSentAt: null }, 1440),
    ).toBe("remind");
    expect(
      slaStatus(min(2), { assignedAt: at, reminderSentAt: null }, 1440),
    ).toBe("escalate");
    expect(
      slaStatus(min(2), { assignedAt: null, reminderSentAt: null }, 1440),
    ).toBe("none");
  });
});

test("median", () => {
  expect(median([])).toBeNull();
  expect(median([5, 1, 3])).toBe(3);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});
