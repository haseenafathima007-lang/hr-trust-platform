import { describe, expect, test } from "vitest";
import {
  CANONICAL_FIELDS,
  CanonicalSchema,
  SENSITIVE_FIELDS,
  isCanonicalField,
} from "@/lib/ingest/canonical";

describe("canonical fields", () => {
  test("match DATA_MODEL §4 Canonical import fields", () => {
    expect(CANONICAL_FIELDS).toHaveLength(20);
    expect(Object.keys(CanonicalSchema.shape)).toEqual([...CANONICAL_FIELDS]);
  });

  test("schema accepts partial string records and rejects non-strings and unknown types", () => {
    expect(CanonicalSchema.parse({ full_name: "A B" })).toEqual({
      full_name: "A B",
    });
    expect(CanonicalSchema.safeParse({ pan: 123 }).success).toBe(false);
  });

  test("sensitive fields", () => {
    expect([...SENSITIVE_FIELDS].sort()).toEqual([
      "aadhaar",
      "bank_account",
      "monthly_gross",
      "pan",
    ]);
  });

  test("isCanonicalField", () => {
    expect(isCanonicalField("ifsc")).toBe(true);
    expect(isCanonicalField("salary")).toBe(false);
  });
});
