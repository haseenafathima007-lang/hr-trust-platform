import { describe, expect, test } from "vitest";
import {
  DECAY_DAYS,
  WEIGHTS,
  fieldFreshness,
  freshnessBand,
  maskForNudge,
  maskIdentifier,
  orgScore,
  recordScore,
  selectNudges,
} from "@/lib/freshness";

const NOW = new Date("2026-06-01T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

describe("DECAY_DAYS and WEIGHTS (FRS-1, FRS-2)", () => {
  test("windows and weights", () => {
    expect([
      DECAY_DAYS.bank_account,
      DECAY_DAYS.ifsc,
      DECAY_DAYS.phone,
      DECAY_DAYS.address,
      DECAY_DAYS.pan,
    ]).toEqual([180, 180, 365, 365, 730]);
    expect([
      WEIGHTS.bank_account,
      WEIGHTS.ifsc,
      WEIGHTS.pan,
      WEIGHTS.aadhaar,
      WEIGHTS.phone,
    ]).toEqual([3, 3, 3, 1, 1]);
  });
});

describe("fieldFreshness", () => {
  test.each([
    ["verified now", 0, 1],
    ["exactly at the window", 180, 1],
    ["half way to 2× window", 270, 0.5],
    ["exactly at 2× window", 360, 0],
    ["beyond 2× window", 900, 0],
  ])("bank_account %s", (_l, days, expected) =>
    expect(fieldFreshness(daysAgo(days), NOW, "bank_account")).toBeCloseTo(
      expected,
      10,
    ),
  );

  test("null, invalid and future dates", () => {
    expect(fieldFreshness(null, NOW, "phone")).toBe(0);
    expect(fieldFreshness("not a date", NOW, "phone")).toBe(0);
    expect(
      fieldFreshness(new Date(NOW.getTime() + 86_400_000), NOW, "phone"),
    ).toBe(1);
    expect(fieldFreshness(daysAgo(365 + 73), NOW, "phone")).toBeCloseTo(
      0.8,
      10,
    );
  });
});

describe("recordScore and orgScore", () => {
  test("weighted average × 100, payroll-critical fields weigh 3", () => {
    // bank (w3) fresh, phone (w1) never verified → 3/4
    expect(
      recordScore(
        [
          { field: "bank_account", verifiedAt: NOW },
          { field: "phone", verifiedAt: null },
        ],
        NOW,
      ),
    ).toBe(75);
    expect(
      recordScore(
        [
          { field: "bank_account", verifiedAt: null },
          { field: "phone", verifiedAt: NOW },
        ],
        NOW,
      ),
    ).toBe(25);
  });
  test("empty and unknown fields", () => {
    expect(recordScore([], NOW)).toBe(0);
    expect(recordScore([{ field: "salary_band", verifiedAt: NOW }], NOW)).toBe(
      0,
    );
  });
  test("org score is the mean of active records", () => {
    expect(
      orgScore([
        { status: "active", score: 80 },
        { status: "active", score: 41 },
        { status: "exited", score: 0 },
      ]),
    ).toBe(61);
    expect(orgScore([])).toBe(0);
  });
  test("bands: Fresh ≥ 80, Ageing 50–79, Stale < 50", () => {
    expect([
      freshnessBand(80),
      freshnessBand(79),
      freshnessBand(50),
      freshnessBand(49),
    ]).toEqual(["fresh", "ageing", "ageing", "stale"]);
  });
});

describe("selectNudges (FRS-3)", () => {
  const record = (
    employeeId: string,
    fields: [string, number | null][],
    status = "active",
  ) => ({
    employeeId,
    status,
    fields: fields.map(([field, days]) => ({
      field,
      verifiedAt: days === null ? null : daysAgo(days),
    })),
  });

  test("one field per employee: the most payroll-critical stale one", () => {
    const picks = selectNudges(
      [
        record("a", [
          ["phone", null],
          ["bank_account", 200],
          ["pan", 1500],
          ["full_name", null],
        ]),
      ],
      NOW,
      new Map(),
    );
    // bank_account and pan both weigh 3; pan is less fresh (0 vs 0.89)
    expect(picks).toEqual([{ employeeId: "a", field: "pan", freshness: 0 }]);
  });

  test("weight beats staleness, and fresh or non-nudgeable fields are skipped", () => {
    expect(
      selectNudges(
        [
          record("a", [
            ["phone", null],
            ["ifsc", 300],
          ]),
        ],
        NOW,
        new Map(),
      )[0]?.field,
    ).toBe("ifsc");
    expect(
      selectNudges(
        [
          record("a", [
            ["bank_account", 10],
            ["full_name", null],
            ["designation", null],
          ]),
        ],
        NOW,
        new Map(),
      ),
    ).toEqual([]);
  });

  test("skips exited employees and those nudged in the last 7 days", () => {
    const records = [
      record("a", [["phone", null]]),
      record("b", [["phone", null]], "exited"),
      record("c", [["phone", null]]),
    ];
    const last = new Map<string, Date>([
      ["a", daysAgo(6.9)],
      ["c", daysAgo(7)],
    ]);
    expect(selectNudges(records, NOW, last).map((p) => p.employeeId)).toEqual([
      "c",
    ]);
    expect(
      selectNudges(records, NOW, last, { ignoreCooldown: true }).map(
        (p) => p.employeeId,
      ),
    ).toEqual(["a", "c"]);
  });
});

describe("masking", () => {
  test("identifiers as XXXX-XXXX-1234", () => {
    expect(maskIdentifier("4421")).toBe("XXXX-XXXX-4421");
    expect(maskIdentifier(null)).toBeNull();
  });
  test("nudge masks never show the whole value", () => {
    expect(maskForNudge("bank_account", "000099990001")).toBe("XXXX-XXXX-0001");
    expect(maskForNudge("phone", "+919000010001")).toBe("ending 0001");
    expect(maskForNudge("email", "esha@example.com")).toBe("e•••@example.com");
    expect(maskForNudge("address", "12 Demo Street, Pune")).toBe("12 Dem…");
    expect(maskForNudge("ifsc", null)).toBe("not on file");
  });
});
