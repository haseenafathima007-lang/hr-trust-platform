import { requireEmployeeContext } from "@/lib/employees/context";
import { getProfile, updateEmployee } from "@/lib/employees/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** GET: profile with masked sensitive fields and provenance. 404 when RLS hides the record. */
export const GET = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    const response = ok(await getProfile(ctx, (await params).id));
    response.headers.set("Cache-Control", "no-store");
    return response;
  },
);

/** PATCH: own contact fields (employee) or any non-sensitive field (hr/admin). */
export const PATCH = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireEmployeeContext();
    return ok(
      await updateEmployee(ctx, (await params).id, await request.json()),
    );
  },
);
