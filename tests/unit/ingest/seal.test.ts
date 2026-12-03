import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { decryptField } from "@/lib/crypto/fields";
import {
  SALARY_MASK,
  displayValue,
  fromTokens,
  sealRaw,
  sealValues,
  tokenize,
  type Sealed,
} from "@/lib/ingest/seal";

beforeEach(() => {
  vi.stubEnv("FIELD_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("FIELD_HASH_KEY", randomBytes(32).toString("base64"));
});
afterEach(() => vi.unstubAllEnvs());

describe("seal", () => {
  test("sensitive values are encrypted with last4 and a keyed hash; others stay plain", () => {
    const sealed = sealValues({
      full_name: "Asha Rao",
      pan: "FAKEP0001Z",
      bank_account: "000099990001",
      monthly_gross: "45000",
    });
    expect(sealed.full_name).toBe("Asha Rao");
    const pan = sealed.pan as Sealed;
    expect(decryptField(pan.enc)).toBe("FAKEP0001Z");
    expect(pan.last4).toBe("001Z");
    expect(pan.hash).toMatch(/^[0-9a-f]{64}$/);
    expect((sealed.monthly_gross as Sealed).last4).toBeUndefined();
    expect(JSON.stringify(sealed)).not.toContain("FAKEP0001Z");
    expect(JSON.stringify(sealed)).not.toContain("000099990001");
  });

  test("raw cells in ignored or unrecognised columns are encrypted too", () => {
    const raw = sealRaw(
      {
        Name: "Asha",
        "PAN No": "FAKEP0098Z",
        "Old PAN Ref": "FAKEP0099Z",
        Remarks: "45000 per month",
        Blank: "",
      },
      { Name: "full_name", "PAN No": null },
    );
    expect(raw.Name).toBe("Asha");
    expect(raw.Blank).toBe("");
    const text = JSON.stringify(raw);
    for (const v of ["FAKEP0098Z", "FAKEP0099Z", "45000"])
      expect(text).not.toContain(v);
    expect(decryptField((raw["Old PAN Ref"] as { enc: string }).enc)).toBe(
      "FAKEP0099Z",
    );
  });

  test("raw cells under sensitive headers are encrypted", () => {
    const raw = sealRaw(
      { Name: "Asha", "PAN No": "FAKEP0001Z", Notes: "x" },
      { Name: "full_name", "PAN No": "pan", Notes: null },
    );
    expect(raw.Name).toBe("Asha");
    expect(JSON.stringify(raw)).not.toContain("FAKEP0001Z");
  });

  test("tokens compare equal exactly when plaintext is equal and map back to sealed values", () => {
    const a = tokenize(
      JSON.parse(
        JSON.stringify(
          sealValues({ pan: "FAKEP0001Z", phone: "+919000010001" }),
        ),
      ),
    );
    const b = tokenize(
      JSON.parse(JSON.stringify(sealValues({ pan: "FAKEP0001Z" }))),
    );
    const c = tokenize(
      JSON.parse(JSON.stringify(sealValues({ pan: "FAKEP0002Z" }))),
    );
    expect(a.values.pan).toBe(b.values.pan);
    expect(a.values.pan).not.toBe(c.values.pan);
    expect(a.values.phone).toBe("+919000010001");
    expect(fromTokens(a.values, a.sealed).pan).toMatchObject({ last4: "001Z" });
  });

  test("display masks identifiers as XXXX-XXXX-1234 and never shows salary", () => {
    expect(displayValue("bank_account", { last4: "4421" })).toBe(
      "XXXX-XXXX-4421",
    );
    expect(displayValue("pan", "FAKEP0001Z")).toBe("XXXX-XXXX-001Z");
    expect(displayValue("monthly_gross", "45000")).toBe(SALARY_MASK);
    expect(displayValue("phone", "+919000010001")).toBe("+919000010001");
    expect(displayValue("phone", null)).toBeNull();
  });
});
