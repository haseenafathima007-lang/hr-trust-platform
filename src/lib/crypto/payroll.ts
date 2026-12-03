import "server-only";
import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { decryptField } from "./fields";
import { safeEqual } from "./tokens";

/**
 * A completed pre-payroll check is signed by the server. Check and flag rows are written with the
 * user's session (RLS), so a check row inserted directly through the API has no valid signature and
 * cannot unlock an export. The signature covers the check identity and its flag count.
 */
export interface CheckSeal {
  checkId: string;
  orgId: string;
  period: string;
  createdBy: string;
  flagCount: number;
}

function digest(seal: CheckSeal): string {
  return createHmac("sha256", Buffer.from(env.ACTION_TOKEN_SECRET, "base64"))
    .update(
      [
        "payroll-check-v1",
        seal.checkId,
        seal.orgId,
        seal.period,
        seal.createdBy,
        String(seal.flagCount),
      ].join("|"),
    )
    .digest("base64url");
}

export const signCheck = (seal: CheckSeal) => digest(seal);
export const verifyCheck = (seal: CheckSeal, signature: string | null) =>
  !!signature && safeEqual(digest(seal), signature);

/**
 * PAY_OUTLIER: gross salary for a system check. The run is logged once in access_log by
 * payroll_salary_history() and audit-logged by the service; no row per employee (by design).
 */
export function decryptGross(enc: string): number {
  const value = Number(decryptField(enc));
  if (!Number.isFinite(value)) throw new Error("Invalid gross amount");
  return value;
}

/**
 * Payroll export (PAY-5). payroll_export_rows() has already written one access_log 'export' row
 * per employee in the same transaction that returned these ciphertexts.
 */
export function decryptExportRow(row: {
  bank_account_enc: string | null;
  pan_enc: string | null;
  gross_enc: string | null;
}) {
  return {
    bankAccount: row.bank_account_enc
      ? decryptField(row.bank_account_enc)
      : null,
    pan: row.pan_enc ? decryptField(row.pan_enc) : null,
    gross: row.gross_enc ? Number(decryptField(row.gross_enc)) : null,
  };
}
