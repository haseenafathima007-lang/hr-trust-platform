import { runJobsNow } from "@/jobs/demo";
import { requireDemoOperator } from "@/lib/demo";
import { ok, withHandler } from "@/lib/http";

/** POST (DEMO_MODE, hr/admin): run escalations, freshness nudges and offboarding now. No input. */
export const POST = withHandler(async () => {
  const session = await requireDemoOperator();
  return ok(await runJobsNow(session.orgId));
});
