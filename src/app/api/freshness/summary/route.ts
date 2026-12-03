import { requireEmployeeContext } from "@/lib/employees/context";
import { getFreshnessSummary } from "@/lib/employees/service";
import { ok, withHandler } from "@/lib/http";

/** GET: org score, band distribution and the stalest 20 records (hr/admin). */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  return ok(await getFreshnessSummary(ctx, 20));
});
