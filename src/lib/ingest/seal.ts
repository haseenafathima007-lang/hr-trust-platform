import "server-only";
import {
  encryptField,
  hashForDuplicate,
  hashIdentifier,
  last4,
} from "@/lib/crypto/fields";
import {
  SENSITIVE_FIELDS,
  type Canonical,
  type CanonicalField,
} from "./canonical";
import type { ColumnMapping } from "./mapping";

/** A sensitive value at rest: AES-GCM ciphertext, masked suffix and keyed hash (for equality). */
export interface Sealed {
  enc: string;
  last4?: string;
  hash: string;
}

export type FieldValue = string | Sealed;
export type FieldValues = Partial<Record<CanonicalField, FieldValue>>;

export const isSealed = (v: unknown): v is Sealed =>
  typeof v === "object" && v !== null && typeof (v as Sealed).enc === "string";

export function hashSensitive(field: CanonicalField, plain: string): string {
  return field === "bank_account"
    ? hashForDuplicate(plain)
    : hashIdentifier(field, plain);
}

export function sealField(field: CanonicalField, plain: string): FieldValue {
  if (!SENSITIVE_FIELDS.has(field)) return plain;
  return {
    enc: encryptField(plain),
    // Salary amounts use a fixed mask and never store a suffix (AGENTS.md rule 3).
    ...(field === "monthly_gross" ? {} : { last4: last4(plain) }),
    hash: hashSensitive(field, plain),
  };
}

/** Plaintext canonical values → storable values (sensitive ones sealed). */
export function sealValues(values: Partial<Canonical>): FieldValues {
  const out: FieldValues = {};
  for (const [field, value] of Object.entries(values) as [
    CanonicalField,
    string,
  ][]) {
    if (value) out[field] = sealField(field, value);
  }
  return out;
}

/**
 * Raw cells for import_rows.raw. Only cells mapped to a known non-sensitive field stay plain;
 * cells in sensitive, ignored or unrecognised columns are encrypted, because an unmapped
 * column can still hold a PAN, bank account or salary.
 */
export function sealRaw(
  raw: Record<string, string>,
  mapping: ColumnMapping,
): Record<string, string | { enc: string }> {
  const out: Record<string, string | { enc: string }> = {};
  for (const [header, value] of Object.entries(raw)) {
    const field = mapping[header];
    const plain = !!field && !SENSITIVE_FIELDS.has(field);
    out[header] = plain || !value ? value : { enc: encryptField(value) };
  }
  return out;
}

/**
 * Stored normalized JSON → comparable values for buildGolden(): sensitive values become
 * opaque tokens ("#<hash>") that compare equal exactly when the plaintext is equal.
 */
export function tokenize(normalized: unknown): {
  values: Partial<Canonical>;
  sealed: Map<string, Sealed>;
} {
  const values: Partial<Canonical> = {};
  const sealed = new Map<string, Sealed>();
  if (typeof normalized !== "object" || normalized === null)
    return { values, sealed };
  for (const [field, value] of Object.entries(normalized) as [
    CanonicalField,
    unknown,
  ][]) {
    if (typeof value === "string") values[field] = value;
    else if (isSealed(value)) {
      const token = `#${value.hash}`;
      values[field] = token;
      sealed.set(token, value);
    }
  }
  return { values, sealed };
}

export function fromTokens(
  values: Partial<Canonical>,
  sealed: Map<string, Sealed>,
): FieldValues {
  const out: FieldValues = {};
  for (const [field, value] of Object.entries(values) as [
    CanonicalField,
    string,
  ][]) {
    if (!value) continue;
    out[field] =
      value.startsWith("#") && sealed.has(value)
        ? (sealed.get(value) as Sealed)
        : value;
  }
  return out;
}

export const SALARY_MASK = "Hidden (salary)";

/** Display form; sensitive identifiers as XXXX-XXXX-1234 (PRV-2), salary never shown. */
export function displayValue(
  field: CanonicalField,
  value: FieldValue | { last4?: string | null } | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  if (field === "monthly_gross") return SALARY_MASK;
  if (typeof value === "string")
    return SENSITIVE_FIELDS.has(field) ? `XXXX-XXXX-${value.slice(-4)}` : value;
  return value.last4 ? `XXXX-XXXX-${value.last4}` : "XXXX-XXXX-XXXX";
}
