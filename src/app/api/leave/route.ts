import { z } from "zod";
import { listLeave, submitLeave } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

/** POST: submit a leave request (APR-1..4). Returns { id, status, days }. */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  return ok(await submitLeave(ctx, await request.json()), 201);
});

/** GET ?scope=mine|team|all (RLS decides what each role sees). */
export const GET = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  const scope = z
    .enum(["mine", "team", "all"])
    .default("mine")
    .parse(new URL(request.url).searchParams.get("scope") ?? undefined);
  return ok({ requests: await listLeave(ctx, scope) });
});
