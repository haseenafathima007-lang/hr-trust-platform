import { requireEmployeeContext } from "@/lib/employees/context";
import { ok, withHandler } from "@/lib/http";
import { getAccessLog } from "@/lib/privacy/service";

type Params = { params: Promise<{ id: string }> };

/**
 * GET ?filter=all|reveal|export|denied&before=&limit=: Who viewed my data (PRV-4), newest first.
 * The subject or hr/admin; anyone else gets 403 and the attempt is logged.
 */
export const GET = withHandler(async (request: Request, { params }: Params) => {
  const ctx = await requireEmployeeContext();
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const response = ok(await getAccessLog(ctx, (await params).id, query));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
