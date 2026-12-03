import { requireEmployeeContext } from "@/lib/employees/context";
import { ListQuerySchema, listEmployees } from "@/lib/employees/service";
import { ok, withHandler } from "@/lib/http";

/** GET /api/employees?query=&department=&status= (manager and above; RLS limits rows). */
export const GET = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  const query = ListQuerySchema.parse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  return ok(await listEmployees(ctx, query));
});
