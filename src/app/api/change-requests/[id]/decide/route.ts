import { requireEmployeeContext } from "@/lib/employees/context";
import { decideChangeRequest } from "@/lib/employees/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** POST { decision: "approved" | "rejected" } (hr/admin). */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(
      await decideChangeRequest(ctx, (await params).id, await request.json()),
    );
  },
);
