import { z } from "zod";
import { runFreshness } from "@/jobs/freshness";
import { requireRole } from "@/lib/auth/session";
import { ok, withHandler } from "@/lib/http";

const BodySchema = z.object({
  employeeIds: z.array(z.uuid()).min(1).max(500),
  force: z.boolean().default(false),
});

/** POST { employeeIds, force? }: nudge now. `force` skips the 7-day limit and is audit-logged. */
export const POST = withHandler(async (request: Request) => {
  const session = await requireRole("hr", "admin");
  const body = BodySchema.parse(await request.json());
  const summary = await runFreshness({
    orgId: session.orgId,
    employeeIds: body.employeeIds,
    force: body.force ? { actorId: session.employeeId } : undefined,
  });
  return ok({ scanned: summary.scanned, nudged: summary.nudged });
});
