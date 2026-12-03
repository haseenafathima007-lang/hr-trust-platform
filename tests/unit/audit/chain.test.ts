import { describe, expect, test } from "vitest";
import {
  canonicalJson,
  ChainVerifier,
  compareKeys,
  pgTimestampUtc,
  RawJson,
  rowContent,
  rowHash,
  type AccessRow,
} from "@/lib/audit/chain";

describe("canonical JSON (PostgreSQL jsonb text rules)", () => {
  test("keys by byte length, then bytewise; ', ' and ': ' separators", () => {
    expect(
      canonicalJson({ org_id: "o", a: 1, after: null, bb: [1, "x"] }),
    ).toBe('{"a": 1, "bb": [1, "x"], "after": null, "org_id": "o"}');
    // Byte length, not UTF-16 length: "é" is 2 bytes.
    expect(compareKeys("é", "ab")).toBeGreaterThan(0); // same 2 bytes, then 0xC3 > 0x61
    expect(["é", "abc", "a"].sort(compareKeys)).toEqual(["a", "é", "abc"]);
  });
  test("escapes like escape_json", () => {
    expect(canonicalJson('a"b\\c\nd\te\u0001f\u007f/é')).toBe(
      '"a\\"b\\\\c\\nd\\te\\u0001f\u007f/é"',
    );
  });
  test("raw jsonb text is embedded as is", () => {
    expect(canonicalJson({ before: new RawJson('{"x": 1.50}') })).toBe(
      '{"before": {"x": 1.50}}',
    );
  });
  test("timestamps in UTC with trimmed microseconds", () => {
    expect(pgTimestampUtc("2026-12-03T10:11:12.123400+00:00")).toBe(
      "2026-12-03T10:11:12.1234+00:00",
    );
    expect(pgTimestampUtc("2026-12-03T15:41:12.5+05:30")).toBe(
      "2026-12-03T10:11:12.5+00:00",
    );
    expect(pgTimestampUtc("2026-12-31T23:30:00Z")).toBe(
      "2026-12-31T23:30:00+00:00",
    );
    expect(() => pgTimestampUtc("yesterday")).toThrow();
  });
});

describe("chain verifier", () => {
  const make = (prev: string, id: number, reason: string): AccessRow => {
    const row: AccessRow = {
      id,
      org_id: "00000000-0000-4000-8000-000000000001",
      actor_id: null,
      subject_employee_id: null,
      field_name: "pan",
      action: "view",
      reason,
      created_at: `2026-12-03T10:00:0${id}+00:00`,
      prev_hash: prev,
      hash: "",
    };
    row.hash = rowHash(prev, rowContent("access_log", row));
    return row;
  };
  test("an intact chain, then a modified row and a broken link", () => {
    const a = make("GENESIS", 1, "one");
    const b = make(a.hash, 2, "two");
    const c = make(b.hash, 3, "three");
    const ok = new ChainVerifier("access_log");
    [a, b, c].forEach((r) => ok.add(r));
    expect(ok.result()).toEqual({ ok: true, firstBrokenId: null, entries: 3 });

    const edited = new ChainVerifier("access_log");
    [a, { ...b, reason: "changed" }, c].forEach((r) => edited.add(r));
    expect(edited.result()).toMatchObject({ ok: false, firstBrokenId: 2 });

    const deleted = new ChainVerifier("access_log");
    [a, c].forEach((r) => deleted.add(r));
    expect(deleted.result()).toMatchObject({ ok: false, firstBrokenId: 3 });
  });
});
