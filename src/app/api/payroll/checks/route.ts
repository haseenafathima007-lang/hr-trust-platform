import { z } from "zod";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { listChecks, runCheck } from "@/lib/payroll/service";

/** POST { period: "YYYY-MM" }: run the pre-payroll input check (payroll, hr, admin). */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  const { period } = z
    .object({ period: z.string().regex(/^\d{4}-\d{2}$/) })
    .parse(await request.json());
  return ok(await runCheck(ctx, period), 201);
});

/** GET: check history, newest first. */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  return ok({ checks: await listChecks(ctx) });
});
