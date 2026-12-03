import { runFreshness } from "@/jobs/freshness";
import { safeEqual } from "@/lib/crypto/tokens";
import { env } from "@/lib/env";
import { fail, ok, withHandler } from "@/lib/http";

/** POST with `Authorization: Bearer $CRON_SECRET`: the daily nudge run (FRS-3). */
export const POST = withHandler(async (request: Request) => {
  const header = request.headers.get("authorization") ?? "";
  if (!safeEqual(header, `Bearer ${env.CRON_SECRET}`))
    return fail("UNAUTHENTICATED", "Invalid cron secret", 401);
  const { scanned, nudged } = await runFreshness();
  return ok({ scanned, nudged });
});
