import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { overrideFlag } from "@/lib/payroll/service";

type Params = { params: Promise<{ id: string }> };

/** POST { reason } (≥ 15 characters): HR/admin override, audit-logged. */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(await overrideFlag(ctx, (await params).id, await request.json()));
  },
);
