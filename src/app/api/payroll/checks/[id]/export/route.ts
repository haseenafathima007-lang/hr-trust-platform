import { z } from "zod";
import { requireEmployeeContext } from "@/lib/employees/context";
import { withHandler } from "@/lib/http";
import { exportCsv } from "@/lib/payroll/service";

type Params = { params: Promise<{ id: string }> };

/** GET ?format=generic|tally: CSV download of payroll inputs. 409 while critical flags block it. */
export const GET = withHandler(async (request: Request, { params }: Params) => {
  const ctx = await requireEmployeeContext();
  const format = z
    .enum(["generic", "tally"])
    .parse(new URL(request.url).searchParams.get("format") ?? "generic");
  const { filename, csv } = await exportCsv(ctx, (await params).id, format);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
