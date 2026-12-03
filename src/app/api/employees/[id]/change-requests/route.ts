import { requireEmployeeContext } from "@/lib/employees/context";
import { createChangeRequest } from "@/lib/employees/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** POST { field, newValue }: the employee's own sensitive change request (FRS-5). */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(
      await createChangeRequest(ctx, (await params).id, await request.json()),
      201,
    );
  },
);
