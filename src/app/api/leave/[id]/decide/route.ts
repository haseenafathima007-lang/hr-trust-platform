import { decideLeave } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** POST { decision, note? } from the signed-in UI: current approver or hr/admin. */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(await decideLeave(ctx, (await params).id, await request.json()));
  },
);
