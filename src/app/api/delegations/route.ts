import { createDelegation, listDelegations } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { AppError, ok, withHandler } from "@/lib/http";

/** GET: delegations where the caller is approver or delegate. */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  if (ctx.role === "employee")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  return ok({ delegations: await listDelegations(ctx) });
});

/** POST { delegateId, startDate, endDate } (manager and above). */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  return ok(await createDelegation(ctx, await request.json()), 201);
});
