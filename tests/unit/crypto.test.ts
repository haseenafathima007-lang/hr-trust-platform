import { randomBytes } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import {
  encryptField,
  decryptField,
  last4,
  hashForDuplicate,
  hashIdentifier,
} from "@/lib/crypto/fields";
import { createActionToken, hashToken, safeEqual } from "@/lib/crypto/tokens";
afterEach(() => vi.unstubAllEnvs());
test("GCM authenticates the value and key", () => {
  vi.stubEnv("FIELD_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  const cipher = encryptField("demo");
  expect(decryptField(cipher)).toBe("demo");
  expect(encryptField("demo")).not.toBe(cipher);
  const bytes = Buffer.from(cipher, "base64");
  bytes[28] = bytes[28]! ^ 1;
  expect(() => decryptField(bytes.toString("base64"))).toThrow();
  vi.stubEnv("FIELD_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  expect(() => decryptField(cipher)).toThrow();
});
test("mask suffix and normalized keyed hash", () => {
  vi.stubEnv("FIELD_HASH_KEY", randomBytes(32).toString("base64"));
  expect(last4("00001234")).toBe("1234");
  expect(hashForDuplicate("0000 1234")).toBe(hashForDuplicate("00001234"));
});
test("tokens are unique and comparable by digest", () => {
  const a = createActionToken(),
    b = createActionToken();
  expect(Buffer.from(a.token, "base64url")).toHaveLength(32);
  expect(a.token).not.toBe(b.token);
  expect(safeEqual(hashToken(a.token), a.tokenHash)).toBe(true);
  expect(safeEqual(b.tokenHash, a.tokenHash)).toBe(false);
  expect(safeEqual("x", "xx")).toBe(false);
});

test("identifier hash is keyed, kind-scoped and ignores spacing and case", () => {
  vi.stubEnv("FIELD_HASH_KEY", randomBytes(32).toString("base64"));
  expect(hashIdentifier("pan", "fakep 0001z")).toBe(
    hashIdentifier("pan", "FAKEP0001Z"),
  );
  expect(hashIdentifier("pan", "FAKEP0001Z")).not.toBe(
    hashIdentifier("aadhaar", "FAKEP0001Z"),
  );
  const before = hashIdentifier("pan", "FAKEP0001Z");
  vi.stubEnv("FIELD_HASH_KEY", randomBytes(32).toString("base64"));
  expect(hashIdentifier("pan", "FAKEP0001Z")).not.toBe(before);
});
