import { fastForwardApprovals } from "@/jobs/demo";
import { requireDemoOperator } from "@/lib/demo";
import { ok, withHandler } from "@/lib/http";

/** POST (DEMO_MODE, hr/admin): move open leave requests 48 hours into the past. Audit-logged. No input. */
export const POST = withHandler(async () => {
  const session = await requireDemoOperator();
  return ok(await fastForwardApprovals(session.orgId, session.employeeId, 48));
});
