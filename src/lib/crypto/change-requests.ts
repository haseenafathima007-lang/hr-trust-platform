import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { AppError } from "@/lib/http";
import {
  AADHAAR_RE,
  BANK_ACCOUNT_RE,
  IFSC_RE,
  PAN_RE,
} from "@/lib/ingest/normalize";
import {
  decryptField,
  hashForDuplicate,
  hashIdentifier,
  last4,
} from "./fields";

const FORMAT: Record<string, RegExp> = {
  pan: PAN_RE,
  aadhaar: AADHAAR_RE,
  bank_account: BANK_ACCOUNT_RE,
};

/**
 * Before HR's approval takes effect: proves the stored request value is our own ciphertext and that
 * its last4 and keyed hash match it. The database cannot check this (it never holds the key), and the
 * request function is callable by the employee, so forged ciphertext/last4/hash are caught here.
 * Reading the ciphertext writes access_log (via change_request_payload); the plaintext never leaves
 * this function.
 */
export async function verifyChangeRequestValue(
  supabase: SupabaseClient<Database>,
  requestId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("change_request_payload", {
    p_id: requestId,
  });
  if (error?.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error?.code === "P0002")
    throw new AppError("NOT_FOUND", "Change request not found", 404);
  if (error) throw new AppError("INTERNAL", "Change request check failed", 500);
  const row = data?.[0];
  if (!row) return false;
  if (row.field === "ifsc")
    return (
      !row.enc &&
      !!row.plain &&
      IFSC_RE.test(row.plain) &&
      row.last4 === row.plain.slice(-4)
    );
  const format = FORMAT[row.field];
  if (!format || !row.enc) return false;
  let plain: string;
  try {
    plain = decryptField(row.enc);
  } catch {
    return false;
  }
  const expectedHash =
    row.field === "bank_account"
      ? hashForDuplicate(plain)
      : hashIdentifier(row.field, plain);
  return (
    format.test(plain) &&
    row.last4 === last4(plain) &&
    row.hash === expectedHash
  );
}
