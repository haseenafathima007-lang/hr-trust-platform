import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { askQuestion } from "@/lib/reports/ask";
import { enforce, ipKey, keysOf } from "@/lib/rate-limit";

/**
 * POST { question } (≤ 300 characters) → { spec, description, chart, result } or
 * { refused: true, reason }. Refusals are logged as denied (RPT-3); 20 questions per 10 minutes.
 */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireEmployeeContext();
  enforce("reportAsk", keysOf(ipKey(request.headers)));
  const response = ok(await askQuestion(ctx, await request.json()));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
