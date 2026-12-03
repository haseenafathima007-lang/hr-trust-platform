import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/admin";
import { publicEnv } from "@/lib/env";
import {
  CHANGE_REQUEST_FIELDS,
  isTrackedField,
  maskForNudge,
  type TrackedField,
} from "@/lib/freshness";
import type { CanonicalField } from "@/lib/ingest/canonical";
import { FIELD_LABELS } from "@/lib/ingest/labels";
import { normalizeField } from "@/lib/ingest/normalize";
import { isSealed, sealField } from "@/lib/ingest/seal";
import { notifyRoles } from "@/lib/notify/recipients";
import {
  consumeToken,
  releaseToken,
  verifyToken,
  type ActionTokenRow,
} from "./tokens";

/** What the no-login page needs to render. Contains masked values only. */
export type ActionView =
  | {
      state: "ok";
      purpose: "nudge";
      firstName: string;
      field: TrackedField;
      label: string;
      masked: string;
      needsApproval: boolean;
    }
  | { state: "ok"; purpose: "approve" | "reject" }
  | { state: "invalid" | "expired" | "used" | "revoked" };

export type ActionResult =
  | { ok: true; outcome: "confirmed" | "updated" | "requested" }
  | {
      ok: false;
      code:
        | "INVALID"
        | "EXPIRED"
        | "USED"
        | "REVOKED"
        | "VALIDATION_FAILED"
        | "UNSUPPORTED";
      message: string;
    };

const SENSITIVE_COLUMNS: Partial<Record<TrackedField, string>> = {
  pan: "pan_last4",
  aadhaar: "aadhaar_last4",
  bank_account: "bank_account_last4",
  ifsc: "ifsc",
};

async function loadNudge(token: ActionTokenRow) {
  const admin = createAdminClient();
  const { data: nudge, error } = await admin
    .from("nudges")
    .select("id,org_id,employee_id,field_name,status")
    .eq("id", token.subject_id)
    .eq("org_id", token.org_id)
    .maybeSingle();
  if (error) throw new Error("Nudge lookup failed");
  // The token is bound to one recipient: the nudge must be about that same employee.
  if (
    !nudge ||
    nudge.employee_id !== token.recipient_employee_id ||
    !isTrackedField(nudge.field_name)
  )
    return null;
  return { ...nudge, field: nudge.field_name as TrackedField };
}

async function currentValue(
  orgId: string,
  employeeId: string,
  field: TrackedField,
): Promise<{ firstName: string; value: string | null }> {
  const admin = createAdminClient();
  const { data: e, error } = await admin
    .from("employees")
    .select("*")
    .eq("org_id", orgId)
    .eq("id", employeeId)
    .single();
  if (error || !e) throw new Error("Employee lookup failed");
  const firstName = (e.full_name ?? "").split(/\s+/)[0] || "there";
  const column = SENSITIVE_COLUMNS[field];
  if (column) {
    const { data: s } = await admin
      .from("employee_sensitive")
      .select(column)
      .eq("employee_id", employeeId)
      .maybeSingle();
    const v = (s as Record<string, string | null> | null)?.[column] ?? null;
    return { firstName, value: v };
  }
  const v = (e as unknown as Record<string, unknown>)[field];
  return { firstName, value: typeof v === "string" ? v : null };
}

/** Masked prompt for a nudge, shared by the job (message text) and the no-login page. */
export async function nudgePrompt(
  orgId: string,
  employeeId: string,
  field: TrackedField,
) {
  const { firstName, value } = await currentValue(orgId, employeeId, field);
  // For last4-only columns, maskForNudge keeps only the suffix anyway.
  const label = FIELD_LABELS[field as CanonicalField];
  // Lower-case ordinary labels inside a sentence; keep acronyms and names (PAN, IFSC, Aadhaar).
  const inSentence = ["PAN", "IFSC", "Aadhaar"].includes(label)
    ? label
    : label.toLowerCase();
  return { firstName, label: inSentence, masked: maskForNudge(field, value) };
}

export async function getActionView(token: string): Promise<ActionView> {
  const verified = await verifyToken(token);
  if (!verified.ok) return { state: verified.reason };
  const row = verified.token;
  switch (row.purpose) {
    case "nudge": {
      const nudge = await loadNudge(row);
      if (!nudge) return { state: "invalid" };
      if (nudge.status !== "sent") return { state: "used" };
      const prompt = await nudgePrompt(
        row.org_id,
        nudge.employee_id,
        nudge.field,
      );
      return {
        state: "ok",
        purpose: "nudge",
        firstName: prompt.firstName,
        field: nudge.field,
        label: prompt.label,
        masked: prompt.masked,
        needsApproval: CHANGE_REQUEST_FIELDS.includes(nudge.field),
      };
    }
    default:
      // Leave approvals arrive in Phase 4.
      return { state: "ok", purpose: row.purpose };
  }
}

export const ActionBodySchema = z.object({
  choice: z.enum(["confirm", "update", "approve", "reject"]),
  newValue: z.string().trim().min(1).max(500).optional(),
  note: z.string().trim().max(1000).optional(),
});
export type ActionBody = z.infer<typeof ActionBodySchema>;

const REASON_CODES = {
  invalid: "INVALID",
  expired: "EXPIRED",
  used: "USED",
  revoked: "REVOKED",
} as const;
const REASON_MESSAGES = {
  invalid: "This link is not valid.",
  expired: "This link has expired.",
  used: "This link has already been used.",
  revoked: "This link is no longer active.",
} as const;

async function respondToNudge(
  row: ActionTokenRow,
  body: ActionBody,
): Promise<ActionResult> {
  const nudge = await loadNudge(row);
  if (!nudge)
    return { ok: false, code: "INVALID", message: REASON_MESSAGES.invalid };
  if (nudge.status !== "sent")
    return { ok: false, code: "USED", message: REASON_MESSAGES.used };
  if (body.choice !== "confirm" && body.choice !== "update")
    return {
      ok: false,
      code: "UNSUPPORTED",
      message: "That choice is not available for this link.",
    };

  let value: string | null = null;
  let change: Record<string, string | undefined> | null = null;
  if (body.choice === "update") {
    if (!body.newValue)
      return {
        ok: false,
        code: "VALIDATION_FAILED",
        message: "Enter the new value.",
      };
    const normalized = normalizeField(
      nudge.field as CanonicalField,
      body.newValue,
    );
    if (!normalized.ok)
      return {
        ok: false,
        code: "VALIDATION_FAILED",
        message: normalized.message,
      };
    if (CHANGE_REQUEST_FIELDS.includes(nudge.field)) {
      const sealed = sealField(nudge.field as CanonicalField, normalized.value);
      change = isSealed(sealed)
        ? { enc: sealed.enc, last4: sealed.last4, hash: sealed.hash }
        : { plain: normalized.value, last4: normalized.value.slice(-4) };
    } else {
      value = normalized.value;
    }
  }

  if (!(await consumeToken(row.id)))
    return { ok: false, code: "USED", message: REASON_MESSAGES.used };
  const { data, error } = await createAdminClient().rpc(
    "apply_nudge_response",
    {
      p_nudge: nudge.id,
      p_choice: body.choice,
      p_value: value as string,
      p_change: change as never,
    },
  );
  if (error) {
    await releaseToken(row.id);
    if (error.code === "55000")
      return { ok: false, code: "USED", message: REASON_MESSAGES.used };
    throw new Error("Nudge response failed");
  }
  if (change) {
    await notifyRoles(row.org_id, ["hr"], {
      subject: "A change request needs your review",
      body: `An employee asked to change their ${FIELD_LABELS[nudge.field as CanonicalField]}. Review it: ${publicEnv.NEXT_PUBLIC_APP_URL}/change-requests`,
      linkUrl: `${publicEnv.NEXT_PUBLIC_APP_URL}/change-requests`,
    });
    return { ok: true, outcome: "requested" };
  }
  return { ok: true, outcome: data === "confirmed" ? "confirmed" : "updated" };
}

/** POST /api/actions/:token. Verifies hash, expiry, use and revocation, then applies by purpose. */
export async function performAction(
  token: string,
  input: unknown,
): Promise<ActionResult> {
  const body = ActionBodySchema.parse(input);
  const verified = await verifyToken(token);
  if (!verified.ok)
    return {
      ok: false,
      code: REASON_CODES[verified.reason],
      message: REASON_MESSAGES[verified.reason],
    };
  switch (verified.token.purpose) {
    case "nudge":
      return respondToNudge(verified.token, body);
    default:
      return {
        ok: false,
        code: "UNSUPPORTED",
        message: "This kind of link is not supported yet.",
      };
  }
}
