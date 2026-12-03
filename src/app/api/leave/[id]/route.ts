import { getLeave } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** GET: request with its timeline (APR-7). */
export const GET = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(await getLeave(ctx, (await params).id));
  },
);
