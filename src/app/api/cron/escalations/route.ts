import { runEscalations } from "@/jobs/escalations";
import { safeEqual } from "@/lib/crypto/tokens";
import { env } from "@/lib/env";
import { fail, ok, withHandler } from "@/lib/http";

/** POST with `Authorization: Bearer $CRON_SECRET`: reminders and escalations (APR-5). */
export const POST = withHandler(async (request: Request) => {
  const header = request.headers.get("authorization") ?? "";
  if (!safeEqual(header, `Bearer ${env.CRON_SECRET}`))
    return fail("UNAUTHENTICATED", "Invalid cron secret", 401);
  return ok(await runEscalations());
});
