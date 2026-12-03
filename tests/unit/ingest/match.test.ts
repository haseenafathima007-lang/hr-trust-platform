import { describe, expect, test } from "vitest";
import {
  AUTO_LINK_THRESHOLD,
  HARD_CONFLICT_CAP,
  REVIEW_THRESHOLD,
  blockingKeys,
  candidatePairs,
  clusterBatch,
  decide,
  scorePair,
} from "@/lib/ingest/match";

const ramesh = {
  full_name: "Ramesh Kumar",
  email: "ramesh.kumar@example.com",
  phone: "+919000010001",
  date_of_birth: "1990-04-03",
  pan: "FAKEP0001Z",
  employee_code: "HO-1001",
};

describe("decide", () => {
  test("thresholds", () => {
    expect([AUTO_LINK_THRESHOLD, REVIEW_THRESHOLD]).toEqual([0.92, 0.75]);
    expect(decide(0.92)).toBe("auto_link");
    expect(decide(0.9199)).toBe("review");
    expect(decide(0.75)).toBe("review");
    expect(decide(0.7499)).toBe("create");
  });
});

describe("blockingKeys", () => {
  test("email, phone, pan, bank digits and dob + initial of each full name token", () => {
    expect(blockingKeys({ ...ramesh, bank_account: "0000-9999-0001" })).toEqual(
      [
        "email:ramesh.kumar@example.com",
        "phone:+919000010001",
        "pan:FAKEP0001Z",
        "bank:000099990001",
        "dob:1990-04-03|r",
        "dob:1990-04-03|k",
      ],
    );
  });
  test("initial-only names still produce a dob key", () => {
    expect(
      blockingKeys({ full_name: "K. R.", date_of_birth: "1990-01-01" }),
    ).toEqual(["dob:1990-01-01|k", "dob:1990-01-01|r"]);
  });
  test("nothing to block on", () => {
    expect(blockingKeys({ full_name: "Asha" })).toEqual([]);
  });
});

describe("scorePair", () => {
  test("identical records score 1 with no conflicts", () => {
    expect(scorePair(ramesh, ramesh)).toMatchObject({
      score: 1,
      conflicts: [],
      hardConflict: false,
    });
  });

  test("normalises by the weights present in both records", () => {
    const r = scorePair(
      { email: ramesh.email, full_name: "Ramesh Kumar" },
      {
        email: ramesh.email,
        full_name: "Ramesh Kumar",
        phone: "+919000099999",
      },
    );
    expect(r.score).toBe(1);
    expect(Object.keys(r.fieldScores).sort()).toEqual(["email", "full_name"]);
  });

  test("a changed phone with matching code, email, dob and name variant lands in review", () => {
    const incoming = {
      ...ramesh,
      full_name: "K. Ramesh",
      phone: "+919000060001",
      pan: undefined,
    };
    const r = scorePair(ramesh, incoming);
    expect(decide(r.score)).toBe("review");
    expect(r.conflicts).toEqual(["full_name", "phone"]);
  });

  test("a PAN or DOB hard conflict caps the score at 0.6", () => {
    expect(scorePair(ramesh, { ...ramesh, pan: "FAKEP0002Z" })).toMatchObject({
      score: HARD_CONFLICT_CAP,
      hardConflict: true,
    });
    expect(
      scorePair(ramesh, { ...ramesh, date_of_birth: "1991-04-03" }).score,
    ).toBe(HARD_CONFLICT_CAP);
  });

  test("conflicts list every field that differs after normalization", () => {
    expect(
      scorePair(
        { ...ramesh, location: "Pune" },
        { ...ramesh, location: "Goa", department: "HR" },
      ).conflicts,
    ).toEqual(["location"]);
  });

  test("no common fields scores 0", () => {
    expect(
      scorePair({ email: "a@example.com" }, { phone: "+919000010001" }).score,
    ).toBe(0);
  });
});

describe("clusterBatch", () => {
  test("only pairs sharing a blocking key are compared", () => {
    expect(
      candidatePairs([
        { email: "a@example.com" },
        { email: "b@example.com" },
        { email: "a@example.com" },
      ]),
    ).toEqual([[0, 2]]);
  });

  test("groups the same person, keeps different people apart and reports review pairs", () => {
    const rows = [
      ramesh, // 0
      {
        full_name: "RAMESH KUMAR",
        phone: ramesh.phone,
        email: ramesh.email,
        employee_code: "HO-1001",
      }, // 1: same person
      { full_name: "K. Ramesh", pan: ramesh.pan, employee_code: "HO-1001" }, // 2: same person via PAN
      {
        full_name: "Rakesh Kumar",
        date_of_birth: ramesh.date_of_birth,
        email: "rakesh@example.com",
      }, // 3: different person, same dob
      {
        ...ramesh,
        full_name: "Ramesh K",
        phone: "+919000060001",
        pan: undefined,
        email: ramesh.email,
      }, // 4: changed phone
      { full_name: "Asha Rao", email: "asha@example.com" }, // 5
    ];
    const { clusters, reviewPairs } = clusterBatch(rows);
    expect(clusters).toEqual([[0, 1, 2], [3], [4], [5]]);
    // Row 4 (changed phone) is held for review against its best candidate, row 0.
    expect(reviewPairs).toEqual([
      { a: 0, b: 4, score: 0.798, conflicts: ["full_name", "phone"] },
    ]);
  });

  test("a shared bank account does not merge different people", () => {
    const { clusters } = clusterBatch([
      {
        full_name: "Asha Rao",
        pan: "FAKEP0001Z",
        bank_account: "000099990001",
      },
      {
        full_name: "Vikram Das",
        pan: "FAKEP0002Z",
        bank_account: "000099990001",
      },
    ]);
    expect(clusters).toEqual([[0], [1]]);
  });

  test("union-find is transitive", () => {
    const { clusters } = clusterBatch([
      { full_name: "Asha Rao", email: "asha@example.com" },
      {
        full_name: "Asha Rao",
        email: "asha@example.com",
        phone: "+919000010001",
      },
      { full_name: "A. Rao", phone: "+919000010001" },
    ]);
    expect(clusters).toEqual([[0, 1, 2]]);
  });

  test("empty batch", () => {
    expect(clusterBatch([])).toEqual({ clusters: [], reviewPairs: [] });
  });
});
