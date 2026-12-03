import { z } from "zod";

/** Canonical import fields, in the order listed in docs/DATA_MODEL.md §4. */
export const CANONICAL_FIELDS = [
  "employee_code",
  "full_name",
  "email",
  "phone",
  "date_of_birth",
  "gender",
  "department",
  "designation",
  "location",
  "manager_email",
  "date_of_joining",
  "date_of_exit",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
  "pan",
  "aadhaar",
  "bank_account",
  "ifsc",
  "monthly_gross",
] as const;

export type CanonicalField = (typeof CANONICAL_FIELDS)[number];

export const CanonicalFieldSchema = z.enum(CANONICAL_FIELDS);

const optionalString = z.string().optional();

export const CanonicalSchema = z.object({
  employee_code: optionalString,
  full_name: optionalString,
  email: optionalString,
  phone: optionalString,
  date_of_birth: optionalString,
  gender: optionalString,
  department: optionalString,
  designation: optionalString,
  location: optionalString,
  manager_email: optionalString,
  date_of_joining: optionalString,
  date_of_exit: optionalString,
  address: optionalString,
  emergency_contact_name: optionalString,
  emergency_contact_phone: optionalString,
  pan: optionalString,
  aadhaar: optionalString,
  bank_account: optionalString,
  ifsc: optionalString,
  monthly_gross: optionalString,
});

export type Canonical = z.infer<typeof CanonicalSchema>;

/** Fields encrypted at rest (AGENTS.md rule 3). Never show raw values in logs or prompts. */
export const SENSITIVE_FIELDS: ReadonlySet<CanonicalField> = new Set([
  "pan",
  "aadhaar",
  "bank_account",
  "monthly_gross",
]);

export function isCanonicalField(value: unknown): value is CanonicalField {
  return CanonicalFieldSchema.safeParse(value).success;
}
