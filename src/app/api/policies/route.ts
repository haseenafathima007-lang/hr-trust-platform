import { createPolicy, listPolicies } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { AppError, ok, withHandler } from "@/lib/http";

/** GET: policy rules in priority order (hr/admin). */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  if (!["hr", "admin"].includes(ctx.role))
    throw new AppError("FORBIDDEN", "Access denied", 403);
  return ok({ policies: await listPolicies(ctx) });
});

/** POST { name, priority, rule }: rule is validated against the Zod schema in rules.ts. */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  return ok(await createPolicy(ctx, await request.json()), 201);
});
