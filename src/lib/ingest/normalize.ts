import {
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";
import { z } from "zod";
import type { Canonical, CanonicalField } from "./canonical";
import { excelSerialToIso, isValidYmd, toIso } from "./dates";
import type { ColumnMapping } from "./mapping";

export interface FieldIssue {
  field: CanonicalField;
  code: string;
  /** Never contains the row value. */
  message: string;
}

export interface NormalizeOptions {
  defaultCountry: CountryCode;
}

export interface NormalizedRow {
  values: Partial<Canonical>;
  /** Invalid values; the value is dropped. */
  errors: FieldIssue[];
  /** Accepted values that needed an assumption (e.g. ambiguous dd/mm dates). */
  warnings: FieldIssue[];
}

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const AADHAAR_RE = /^[0-9]{12}$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACCOUNT_RE = /^[0-9]{9,18}$/;

/** Two-digit years at or below this become 20yy, above become 19yy. */
export const TWO_DIGIT_YEAR_PIVOT = 30;

type Result =
  | { ok: true; value: string; warning?: { code: string; message: string } }
  | { ok: false; code: string; message: string };

const ok = (
  value: string,
  warning?: { code: string; message: string },
): Result => ({
  ok: true,
  value,
  warning,
});
const fail = (code: string, message: string): Result => ({
  ok: false,
  code,
  message,
});

export function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function titleWord(word: string): string {
  // Title-case each segment split by hyphen or apostrophe: "o'brien" → "O'Brien".
  return word.replace(/[^\s\-'’]+/gu, (segment) => {
    const chars = Array.from(segment.toLowerCase());
    const first = chars.shift() ?? "";
    return first.toUpperCase() + chars.join("");
  });
}

/** Trimmed, collapsed, title-cased name. Initials keep their dot: "K.RAMESH" → "K. Ramesh". */
export function normalizeName(value: string): string {
  const spaced = collapseSpaces(value.replace(/\.(?=\S)/g, ". "));
  return spaced.split(" ").map(titleWord).join(" ");
}

const emailSchema = z.email();

function normalizeEmail(value: string): Result {
  const email = value.trim().toLowerCase();
  return emailSchema.safeParse(email).success
    ? ok(email)
    : fail("invalid_email", "Not a valid email address.");
}

function normalizePhone(value: string, country: CountryCode): Result {
  const cleaned = value.replace(/^'+/, "").trim();
  const parsed = parsePhoneNumberFromString(cleaned, country);
  if (!parsed || !parsed.isValid())
    return fail("invalid_phone", "Not a valid phone number.");
  return ok(parsed.number);
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function expandYear(raw: string): number {
  const year = Number(raw);
  if (raw.length !== 2) return year;
  return year <= TWO_DIGIT_YEAR_PIVOT ? 2000 + year : 1900 + year;
}

/** Parses supported date shapes to ISO. India default: ambiguous a/b/yyyy is read as dd/mm. */
export function normalizeDate(value: string): Result {
  const v = value.trim();
  const invalid = fail("invalid_date", "Not a recognised date.");

  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(v);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isValidYmd(y, mo, d) ? ok(toIso(y, mo, d)) : invalid;
  }

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(v);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = expandYear(m[3] as string);
    if (a > 12 || a === b || b > 12) {
      // a > 12: unambiguous dd/mm. b > 12: only mm/dd can be valid.
      if (b > 12) {
        return isValidYmd(y, a, b)
          ? ok(toIso(y, a, b), {
              code: "date_read_as_mm_dd",
              message: "Day and month were swapped (mm/dd); please confirm.",
            })
          : invalid;
      }
      return isValidYmd(y, b, a) ? ok(toIso(y, b, a)) : invalid;
    }
    return isValidYmd(y, b, a)
      ? ok(toIso(y, b, a), {
          code: "ambiguous_date",
          message: "Ambiguous date read as dd/mm (India default).",
        })
      : invalid;
  }

  m = /^(\d{1,2})[-/. ]+([A-Za-z]{3,9})[-/., ]+(\d{4}|\d{2})$/.exec(v);
  if (m) {
    const month = MONTHS[(m[2] as string).toLowerCase().slice(0, 3)];
    const fullName = (m[2] as string).toLowerCase();
    const known =
      month !== undefined &&
      (fullName.length <= 4 ||
        new Date(Date.UTC(2000, month - 1, 1))
          .toLocaleString("en", { month: "long", timeZone: "UTC" })
          .toLowerCase() === fullName);
    const y = expandYear(m[3] as string);
    const d = Number(m[1]);
    return known && isValidYmd(y, month, d) ? ok(toIso(y, month, d)) : invalid;
  }

  m = /^(\d{5})(?:\.\d+)?$/.exec(v);
  if (m) {
    const iso = excelSerialToIso(Number(v));
    return iso ? ok(iso) : invalid;
  }
  return invalid;
}

function normalizePattern(
  value: string,
  re: RegExp,
  strip: RegExp,
  code: string,
  message: string,
): Result {
  const cleaned = value.toUpperCase().replace(strip, "");
  return re.test(cleaned) ? ok(cleaned) : fail(code, message);
}

function normalizeAmount(value: string): Result {
  const cleaned = value
    .replace(/(rs\.?|inr|₹)/gi, "")
    .replace(/[,\s]/g, "")
    .replace(/\/-$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned))
    return fail("invalid_amount", "Not a valid amount.");
  return ok(String(Number(cleaned)));
}

function normalizeGender(value: string): Result {
  const v = value.trim().toLowerCase();
  if (["m", "male"].includes(v)) return ok("Male");
  if (["f", "female"].includes(v)) return ok("Female");
  return ok(titleWord(collapseSpaces(value)));
}

export function normalizeField(
  field: CanonicalField,
  value: string,
  options: NormalizeOptions = { defaultCountry: "IN" },
): Result {
  switch (field) {
    case "full_name":
    case "emergency_contact_name":
      return ok(normalizeName(value));
    case "email":
    case "manager_email":
      return normalizeEmail(value);
    case "phone":
    case "emergency_contact_phone":
      return normalizePhone(value, options.defaultCountry);
    case "date_of_birth":
    case "date_of_joining":
    case "date_of_exit":
      return normalizeDate(value);
    case "pan":
      return normalizePattern(
        value,
        PAN_RE,
        /\s+/g,
        "invalid_pan",
        "PAN must look like AAAAA9999A.",
      );
    case "aadhaar":
      return normalizePattern(
        value,
        AADHAAR_RE,
        /[\s-]+/g,
        "invalid_aadhaar",
        "Aadhaar must be 12 digits.",
      );
    case "ifsc":
      return normalizePattern(
        value,
        IFSC_RE,
        /\s+/g,
        "invalid_ifsc",
        "IFSC must look like AAAA0XXXXXX.",
      );
    case "bank_account":
      return normalizePattern(
        value,
        BANK_ACCOUNT_RE,
        /[\s-]+/g,
        "invalid_bank_account",
        "Bank account must be 9 to 18 digits.",
      );
    case "monthly_gross":
      return normalizeAmount(value);
    case "gender":
      return normalizeGender(value);
    case "employee_code":
      return ok(collapseSpaces(value).toUpperCase());
    default:
      return ok(collapseSpaces(value));
  }
}

/** Maps a raw sheet row to canonical fields and normalizes each value. Pure. */
export function normalizeRow(
  raw: Record<string, string>,
  mapping: ColumnMapping,
  options: NormalizeOptions = { defaultCountry: "IN" },
): NormalizedRow {
  const values: Partial<Canonical> = {};
  const errors: FieldIssue[] = [];
  const warnings: FieldIssue[] = [];
  for (const [header, field] of Object.entries(mapping)) {
    if (!field || values[field] !== undefined) continue;
    const rawValue = (raw[header] ?? "").trim();
    if (rawValue === "") continue;
    const result = normalizeField(field, rawValue, options);
    if (result.ok) {
      if (result.value === "") continue;
      values[field] = result.value;
      if (result.warning) warnings.push({ field, ...result.warning });
    } else {
      errors.push({ field, code: result.code, message: result.message });
    }
  }
  return { values, errors, warnings };
}
