import { z } from "zod";
import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { runPreset } from "@/lib/reports/ask";

/** POST { presetId }: run one of the caller's presets without the model (RPT-5). */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  const { presetId } = z
    .object({ presetId: z.string().regex(/^[a-z0-9-]{1,60}$/) })
    .parse(await request.json());
  const response = ok(await runPreset(ctx, presetId));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
