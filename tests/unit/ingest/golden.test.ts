import { describe, expect, test } from "vitest";
import { buildGolden, type SourceRow } from "@/lib/ingest/golden";

const row = (
  values: SourceRow["values"],
  over: Partial<SourceRow> = {},
): SourceRow => ({
  values,
  fileName: "a.xlsx",
  rowNumber: 2,
  batchId: "b1",
  kind: "sheet",
  recency: 0,
  ...over,
});

describe("buildGolden", () => {
  test("merges fields with provenance", () => {
    const g = buildGolden([
      row({ full_name: "Asha Rao", email: "asha@example.com" }),
      row({ phone: "+919000010001" }, { fileName: "b.csv", rowNumber: 7 }),
    ]);
    expect(g.values).toEqual({
      full_name: "Asha Rao",
      email: "asha@example.com",
      phone: "+919000010001",
    });
    expect(g.provenance.phone).toEqual({
      fileName: "b.csv",
      rowNumber: 7,
      batchId: "b1",
      kind: "sheet",
      confidence: "high",
    });
    expect(g.conflicts).toEqual([]);
  });

  test("the most recent file wins over a more frequent older value", () => {
    const g = buildGolden([
      row({ phone: "+919000010001" }, { recency: 1, rowNumber: 2 }),
      row({ phone: "+919000010001" }, { recency: 1, rowNumber: 3 }),
      row({ phone: "+919000060001" }, { recency: 2, fileName: "new.csv" }),
    ]);
    expect(g.values.phone).toBe("+919000060001");
    expect(g.conflicts).toEqual([
      expect.objectContaining({
        field: "phone",
        chosen: "+919000060001",
        needsReview: false,
      }),
    ]);
    expect(g.conflicts[0]?.candidates).toHaveLength(2);
  });

  test("within the same file the most frequent value wins, then the earliest row", () => {
    const g = buildGolden([
      row({ bank_account: "000099990001" }, { rowNumber: 2 }),
      row({ bank_account: "000088880001" }, { rowNumber: 3 }),
      row({ bank_account: "000088880001" }, { rowNumber: 4 }),
    ]);
    expect(g.values.bank_account).toBe("000088880001");
    expect(g.provenance.bank_account?.rowNumber).toBe(3);
    const tie = buildGolden([
      row({ ifsc: "DEMO0000101" }, { rowNumber: 5 }),
      row({ ifsc: "DEMO0000102" }, { rowNumber: 6 }),
    ]);
    expect(tie.values.ifsc).toBe("DEMO0000101");
  });

  test("an existing high-confidence value beats incoming rows", () => {
    const g = buildGolden([row({ phone: "+919000060001" }, { recency: 9 })], {
      values: { phone: "+919000010001" },
      confidence: { phone: "high" },
      provenance: {
        phone: { fileName: "old.xlsx", rowNumber: 4, batchId: "b0" },
      },
    });
    expect(g.values.phone).toBe("+919000010001");
    expect(g.provenance.phone).toMatchObject({
      kind: "existing",
      batchId: "b0",
    });
    expect(g.conflicts[0]?.candidates).toEqual([
      { value: "+919000010001", existing: true },
      { value: "+919000060001", fileName: "a.xlsx", rowNumber: 2 },
    ]);
  });

  test("an existing lower-confidence value is replaced by a sheet value", () => {
    const g = buildGolden([row({ phone: "+919000060001" })], {
      values: { phone: "+919000010001" },
      confidence: { phone: "low" },
    });
    expect(g.values.phone).toBe("+919000060001");
  });

  test("scanned rows never overwrite sheet values, and disagreement is flagged for review", () => {
    const g = buildGolden([
      row({ full_name: "Asha Rao", bank_account: "000099990001" }),
      row(
        { bank_account: "000099990007", address: "1 Main Rd" },
        { kind: "scan", recency: 99, fileName: "form.png", rowNumber: 1 },
      ),
    ]);
    expect(g.values.bank_account).toBe("000099990001");
    expect(g.values.address).toBe("1 Main Rd");
    expect(g.provenance.address).toMatchObject({
      kind: "scan",
      confidence: "low",
    });
    expect(g.conflicts).toEqual([
      expect.objectContaining({ field: "bank_account", needsReview: true }),
    ]);
  });

  test("scanned rows do not overwrite an existing value of any confidence", () => {
    const g = buildGolden([row({ phone: "+919000060001" }, { kind: "scan" })], {
      values: { phone: "+919000010001" },
      confidence: { phone: "low" },
    });
    expect(g.values.phone).toBe("+919000010001");
  });
});
