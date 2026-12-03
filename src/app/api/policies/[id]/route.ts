import { z } from "zod";
import { setPolicyActive } from "@/lib/approvals/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** PATCH { active }: turn a rule on or off (hr/admin). */
export const PATCH = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    const { active } = z
      .object({ active: z.boolean() })
      .parse(await request.json());
    return ok(await setPolicyActive(ctx, (await params).id, active));
  },
);
