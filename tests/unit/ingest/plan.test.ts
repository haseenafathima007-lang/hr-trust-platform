import { describe, expect, test } from "vitest";
import {
  planBatch,
  type ExistingCandidate,
  type IngestRow,
} from "@/lib/ingest/plan";

const hash = { pan: (v: string) => `h:${v}`, bank: (v: string) => `b:${v}` };
let n = 0;
const newId = () => `emp-${++n}`;

const row = (
  values: IngestRow["values"],
  over: Partial<IngestRow> = {},
): IngestRow => ({
  values,
  fileId: "f1",
  fileName: "a.xlsx",
  rowNumber: 2,
  batchId: "b",
  kind: "sheet",
  recency: 0,
  errors: [],
  warnings: [],
  ...over,
});

const asha = {
  full_name: "Asha Rao",
  email: "asha@example.com",
  phone: "+919000010001",
  employee_code: "HO-1",
  date_of_birth: "1990-01-01",
};

const existing = (
  over: Partial<ExistingCandidate> = {},
): ExistingCandidate => ({
  id: "existing-1",
  employee_code: "HO-1",
  full_name: "Asha Rao",
  email: "asha@example.com",
  phone: "+919000010001",
  date_of_birth: "1990-01-01",
  pan_hash: null,
  bank_account_hash: null,
  ...over,
});

describe("planBatch", () => {
  test("new people are created; duplicates within the batch become one employee", () => {
    const { plans, keys } = planBatch(
      [
        row(asha),
        row({ ...asha, full_name: "RAO ASHA" }, { rowNumber: 3 }),
        row({ full_name: "Vikram Das" }),
      ],
      [],
      hash,
      newId,
    );
    expect(plans.map((p) => p.kind)).toEqual(["create", "create"]);
    expect(plans[0]).toMatchObject({ rows: [0, 1] });
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test("a strong match to an existing employee auto-links", () => {
    const { plans } = planBatch(
      [row({ ...asha, address: "1 Main Rd" })],
      [existing()],
      hash,
      newId,
    );
    expect(plans).toEqual([
      expect.objectContaining({
        kind: "auto_link",
        employeeId: "existing-1",
        rows: [0],
      }),
    ]);
  });

  test("PAN is matched against existing employees by keyed hash", () => {
    const { plans } = planBatch(
      [row({ full_name: "A. Rao", pan: "FAKEP0001Z", employee_code: "HO-1" })],
      [existing({ pan_hash: "h:FAKEP0001Z", email: null, phone: null })],
      hash,
      newId,
    );
    expect(plans[0]?.kind).toBe("auto_link");
  });

  test("a medium match goes to review with the existing candidate", () => {
    const { plans } = planBatch(
      [row({ ...asha, phone: "+919000099999", employee_code: undefined })],
      [existing()],
      hash,
      newId,
    );
    expect(plans[0]).toMatchObject({
      kind: "review",
      reason: "match",
      candidate: { employeeId: "existing-1", source: "existing" },
    });
  });

  test("a differing PAN never auto-links (hard conflict)", () => {
    const { plans } = planBatch(
      [row({ ...asha, pan: "FAKEP0002Z" })],
      [existing({ pan_hash: "h:FAKEP0001Z" })],
      hash,
      newId,
    );
    expect(plans[0]?.kind).toBe("create");
    expect(plans[0]).toMatchObject({ notes: ["employee_code_in_use"] });
    expect(
      "golden" in plans[0]! && plans[0].golden.values.employee_code,
    ).toBeUndefined();
  });

  test("a conflicting bank account inside a cluster splits the losing row into review", () => {
    const { plans, keys } = planBatch(
      [
        row({ ...asha, pan: "FAKEP0001Z", bank_account: "000099990001" }),
        row(
          {
            full_name: "Asha Rao",
            pan: "FAKEP0001Z",
            bank_account: "000088880001",
          },
          { rowNumber: 3 },
        ),
      ],
      [],
      hash,
      newId,
    );
    const create = plans.find((p) => p.kind === "create");
    const review = plans.find((p) => p.kind === "review");
    expect(create).toMatchObject({ rows: [0] });
    expect(review).toMatchObject({
      reason: "field_conflict",
      rows: [1],
      conflicts: ["bank_account"],
      candidate: { source: "batch" },
    });
    expect(keys[1]).not.toBe(keys[0]);
  });

  test("held in-batch near-duplicates point at the employee created for their pair", () => {
    const { plans } = planBatch(
      [
        row(asha),
        row(
          { ...asha, full_name: "Asha R", phone: "+919000060001" },
          { fileName: "b.csv", recency: 1 },
        ),
      ],
      [],
      hash,
      newId,
    );
    const create = plans.find((p) => p.kind === "create") as Extract<
      (typeof plans)[number],
      { kind: "create" }
    >;
    expect(plans.find((p) => p.kind === "review")).toMatchObject({
      reason: "match",
      rows: [1],
      candidate: { employeeId: create.employeeId, source: "batch" },
    });
  });

  test("scanned rows always go to review", () => {
    const { plans } = planBatch(
      [
        row(asha),
        row({ ...asha }, { kind: "scan", fileName: "form.png", rowNumber: 1 }),
      ],
      [],
      hash,
      newId,
    );
    expect(plans.map((p) => p.kind)).toEqual(["create", "review"]);
    expect(plans[1]).toMatchObject({
      reason: "scan",
      candidate: { source: "batch" },
    });
  });

  test("rows with no values or no name are errors", () => {
    const { plans } = planBatch(
      [row({}), row({ phone: "+919000010009" })],
      [],
      hash,
      newId,
    );
    expect(plans.map((p) => p.kind === "error" && p.reason)).toEqual([
      "no_values",
      "no_name",
    ]);
  });

  test("an employee code already used by someone else is dropped on create", () => {
    const { plans } = planBatch(
      [row({ full_name: "Vikram Das", employee_code: "HO-1" })],
      [existing()],
      hash,
      newId,
    );
    expect(plans[0]).toMatchObject({
      kind: "create",
      notes: ["employee_code_in_use"],
    });
  });

  test("an existing employee found only by bank hash and name is reviewed, never auto-linked", () => {
    const { plans } = planBatch(
      [row({ full_name: "Asha Rao", bank_account: "000099990001" })],
      [
        existing({
          email: null,
          phone: null,
          employee_code: null,
          date_of_birth: null,
          bank_account_hash: "b:000099990001",
        }),
      ],
      hash,
      newId,
    );
    expect(plans[0]).toMatchObject({
      kind: "review",
      candidate: { employeeId: "existing-1" },
    });
  });
});
