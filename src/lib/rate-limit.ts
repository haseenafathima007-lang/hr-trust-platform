/**
 * In-memory fixed-window rate limits (SECURITY_MODEL §4.6), per IP and per user. Per server process:
 * limits reset on restart and are not shared between instances (fine for the demo; production needs
 * a shared store such as Redis or a database table).
 */
import { env } from "@/lib/env";
import { AppError } from "@/lib/http";

export const POLICIES = {
  /** No-login action submissions (POST /api/actions/*). */
  action: { limit: 10, windowMs: 60_000 },
  /** No-login action page views (GET /a/*). */
  actionView: { limit: 60, windowMs: 60_000 },
  /** Report questions (POST /api/reports/ask). */
  reportAsk: { limit: 20, windowMs: 10 * 60_000 },
  /** Failed sign-in attempts (successful sign-ins are not counted). */
  login: { limit: 10, windowMs: 10 * 60_000 },
  /** Failed sign-ins across all accounts, when no trusted client IP is available (password spraying). */
  loginGlobal: { limit: 100, windowMs: 10 * 60_000 },
  /** Import uploads (POST /api/imports). */
  importUpload: { limit: 5, windowMs: 60_000 },
} as const;
export type Policy = keyof typeof POLICIES;

const buckets = new Map<string, { start: number; count: number }>();

/** Counts one hit for `key` under `policy`; false when the window is full. */
export function hit(policy: Policy, key: string, now = Date.now()): boolean {
  const { limit, windowMs } = POLICIES[policy];
  const id = `${policy}:${key}`;
  const b = buckets.get(id);
  if (!b || now - b.start >= windowMs) {
    buckets.set(id, { start: now, count: 1 });
    if (buckets.size > 20_000)
      for (const [k, v] of buckets)
        if (now - v.start >= POLICIES[k.split(":")[0] as Policy].windowMs)
          buckets.delete(k);
    return true;
  }
  b.count++;
  return b.count <= limit;
}

/** True when `key` is already at its limit, without counting a hit. */
export function blocked(
  policy: Policy,
  key: string,
  now = Date.now(),
): boolean {
  const b = buckets.get(`${policy}:${key}`);
  return (
    !!b &&
    now - b.start < POLICIES[policy].windowMs &&
    b.count >= POLICIES[policy].limit
  );
}

/** True when every key (for example `ip:…` and `user:…`) still has room; all keys are counted. */
export function allow(
  policy: Policy,
  keys: readonly string[],
  now = Date.now(),
): boolean {
  let ok = true;
  for (const k of keys) if (!hit(policy, k, now)) ok = false;
  return ok;
}

const MESSAGES: Record<Policy, string> = {
  action: "Too many attempts. Try again in a minute.",
  actionView: "Too many attempts. Try again in a minute.",
  reportAsk:
    "You have asked 20 questions in 10 minutes. Try again in a few minutes.",
  login: "Too many sign-in attempts. Try again in 10 minutes.",
  loginGlobal: "Too many sign-in attempts. Try again in 10 minutes.",
  importUpload: "Too many uploads. Try again in a minute.",
};

/** Throws 429 RATE_LIMITED (standard error shape via withHandler) when over the limit. */
export function enforce(policy: Policy, keys: readonly string[]): void {
  if (!allow(policy, keys))
    throw new AppError("RATE_LIMITED", MESSAGES[policy], 429);
}

/**
 * The rate-limit key for the client IP, or null when no trusted proxy supplies it. Client-sent
 * X-Forwarded-For is never trusted on its own (Phase 8 review F3): set TRUST_PROXY=true only behind a
 * proxy that overwrites these headers.
 */
export function ipKey(
  headers: Headers,
  trust = env.TRUST_PROXY,
): string | null {
  if (!trust) return null;
  const ip =
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return ip ? `ip:${ip}` : null;
}

/** Drops missing keys (for example no trusted IP). */
export const keysOf = (...keys: (string | null)[]): string[] =>
  keys.filter((k): k is string => !!k);

/** Test helper: forget every bucket. */
export function resetRateLimits(): void {
  buckets.clear();
}
