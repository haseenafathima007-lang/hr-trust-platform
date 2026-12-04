import { getDashboard } from "@/lib/dashboard/service";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";

/** GET: role-specific dashboard widgets (PRODUCT_SPEC §4.7). */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  const response = ok(await getDashboard(ctx));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
