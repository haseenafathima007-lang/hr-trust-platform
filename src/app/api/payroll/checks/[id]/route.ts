import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { getCheck } from "@/lib/payroll/service";

type Params = { params: Promise<{ id: string }> };

/** GET: stats, flags and export readiness for one check. */
export const GET = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(await getCheck(ctx, (await params).id));
  },
);
