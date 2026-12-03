import "server-only";
import { z } from "zod";
import { createActionToken, hashToken, safeEqual } from "@/lib/crypto/tokens";
import { createAdminClient } from "@/lib/db/admin";
import { publicEnv } from "@/lib/env";

/** Single-use, recipient-bound action tokens (AGENTS.md rule 6). Only the SHA-256 hash is stored. */

export type TokenPurpose = "approve" | "reject" | "nudge";
export const DEFAULT_TTL_HOURS = 72;

export interface ActionTokenRow {
  id: string;
  org_id: string;
  purpose: TokenPurpose;
  subject_id: string;
  recipient_employee_id: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}

export type VerifyResult =
  | { ok: true; token: ActionTokenRow }
  | { ok: false; reason: "invalid" | "expired" | "used" | "revoked" };

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const COLUMNS =
  "id,org_id,purpose,subject_id,recipient_employee_id,token_hash,expires_at,used_at,revoked_at";

export async function issueToken(input: {
  orgId: string;
  purpose: TokenPurpose;
  subjectId: string;
  recipientEmployeeId: string;
  ttlHours?: number;
}): Promise<{ id: string; url: string; expiresAt: string }> {
  const args = z
    .object({
      orgId: z.uuid(),
      purpose: z.enum(["approve", "reject", "nudge"]),
      subjectId: z.uuid(),
      recipientEmployeeId: z.uuid(),
      ttlHours: z
        .number()
        .positive()
        .max(DEFAULT_TTL_HOURS)
        .default(DEFAULT_TTL_HOURS),
    })
    .parse(input);
  const { token, tokenHash } = createActionToken();
  const expiresAt = new Date(
    Date.now() + args.ttlHours * 3_600_000,
  ).toISOString();
  const { data, error } = await createAdminClient()
    .from("action_tokens")
    .insert({
      org_id: args.orgId,
      purpose: args.purpose,
      subject_id: args.subjectId,
      recipient_employee_id: args.recipientEmployeeId,
      token_hash: tokenHash,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error("Token issue failed");
  return {
    id: data.id,
    url: `${publicEnv.NEXT_PUBLIC_APP_URL}/a/${token}`,
    expiresAt,
  };
}

/** Looks a token up by hash. Never consumes it (a link preview must not use up the link). */
export async function verifyToken(
  token: string,
  now = new Date(),
): Promise<VerifyResult> {
  if (!TOKEN_FORMAT.test(token)) return { ok: false, reason: "invalid" };
  const hash = hashToken(token);
  const { data, error } = await createAdminClient()
    .from("action_tokens")
    .select(COLUMNS)
    .eq("token_hash", hash)
    .maybeSingle();
  if (error) throw new Error("Token lookup failed");
  if (!data || !safeEqual(data.token_hash, hash))
    return { ok: false, reason: "invalid" };
  const { token_hash: _hash, ...row } = data;
  void _hash;
  if (row.revoked_at) return { ok: false, reason: "revoked" };
  if (row.used_at) return { ok: false, reason: "used" };
  if (new Date(row.expires_at).getTime() <= now.getTime())
    return { ok: false, reason: "expired" };
  // A link stops working when its recipient has left, even one issued after the exit (PRV-5).
  const active = await createAdminClient().rpc("employee_active", {
    p_org: row.org_id,
    p_employee: row.recipient_employee_id,
  });
  if (active.error) throw new Error("Token lookup failed");
  if (!active.data) return { ok: false, reason: "revoked" };
  return { ok: true, token: row as ActionTokenRow };
}

/** Marks a token used in one conditional UPDATE, so of two concurrent calls exactly one succeeds. */
export async function consumeToken(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("action_tokens")
    .update({ used_at: new Date().toISOString() })
    .eq("id", id)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id");
  if (error) throw new Error("Token consume failed");
  return (data ?? []).length === 1;
}

/** Undo a consume when the action itself failed, so the recipient can try again. */
export async function releaseToken(id: string): Promise<void> {
  await createAdminClient()
    .from("action_tokens")
    .update({ used_at: null })
    .eq("id", id);
}

export async function revokeTokensFor(
  subjectId: string,
  purpose?: TokenPurpose,
): Promise<number> {
  let q = createAdminClient()
    .from("action_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("subject_id", subjectId)
    .is("used_at", null)
    .is("revoked_at", null);
  if (purpose) q = q.eq("purpose", purpose);
  const { data, error } = await q.select("id");
  if (error) throw new Error("Token revoke failed");
  return (data ?? []).length;
}
