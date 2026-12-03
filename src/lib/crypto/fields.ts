import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { env } from "@/lib/env";
export function encryptField(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(env.FIELD_ENCRYPTION_KEY, "base64"),
    iv,
  );
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
export function decryptField(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 28 || bytes.toString("base64") !== encoded)
    throw new Error("Invalid encrypted field");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(env.FIELD_ENCRYPTION_KEY, "base64"),
    bytes.subarray(0, 12),
  );
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    cipher.update(bytes.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}
export const last4 = (value: string) => value.slice(-4);
export function hashForDuplicate(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) throw new Error("Expected bank account digits");
  return createHmac("sha256", Buffer.from(env.FIELD_HASH_KEY, "base64"))
    .update(digits)
    .digest("hex");
}
/** Keyed hash of an identifier (e.g. PAN) for equality matching without decryption. */
export function hashIdentifier(kind: string, value: string) {
  const normalized = value.replace(/[\s-]+/g, "").toUpperCase();
  if (!normalized) throw new Error("Expected an identifier");
  return createHmac("sha256", Buffer.from(env.FIELD_HASH_KEY, "base64"))
    .update(`${kind}:${normalized}`)
    .digest("hex");
}
