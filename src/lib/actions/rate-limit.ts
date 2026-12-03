/**
 * Small in-memory fixed-window limiter for no-login action links (SECURITY_MODEL §4.6).
 * Per server instance only; a shared store is needed when running several instances.
 */
const buckets = new Map<string, { start: number; count: number }>();

export function rateLimit(
  key: string,
  limit = 30,
  windowMs = 5 * 60_000,
  now = Date.now(),
): boolean {
  const b = buckets.get(key);
  if (!b || now - b.start >= windowMs) {
    buckets.set(key, { start: now, count: 1 });
    if (buckets.size > 10_000)
      for (const [k, v] of buckets)
        if (now - v.start >= windowMs) buckets.delete(k);
    return true;
  }
  b.count++;
  return b.count <= limit;
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}
