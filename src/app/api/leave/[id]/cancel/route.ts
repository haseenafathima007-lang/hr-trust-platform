import { cancelLeave } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** POST: the requester cancels before a decision. */
export const POST = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(await cancelLeave(ctx, (await params).id));
  },
);
