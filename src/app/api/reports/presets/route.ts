import { istToday } from "@/lib/approvals/dates";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { describe } from "@/lib/reports/compile";
import { presetsFor } from "@/lib/reports/presets";
import { SpecSchema } from "@/lib/reports/spec";

/** GET: preset questions for the caller's role (RPT-5), each with its spec in plain words. */
export const GET = withHandler(async () => {
  const ctx = await requireEmployeeContext();
  return ok({
    presets: presetsFor(ctx.role, istToday(), ctx.employeeId).map((p) => {
      const spec = SpecSchema.parse(p.spec);
      return { id: p.id, label: p.label, spec, description: describe(spec) };
    }),
  });
});
