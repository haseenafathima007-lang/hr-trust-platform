import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { listRows } from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ batchId: string }> };

const QuerySchema = z.object({
  status: z
    .enum([
      "pending",
      "auto_linked",
      "in_review",
      "created",
      "linked",
      "discarded",
      "error",
    ])
    .optional(),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** GET /api/imports/:batchId/rows?status=&page=: paged rows (no row values). */
export const GET = withHandler(async (request: Request, { params }: Params) => {
  const ctx = await requireIngestContext();
  const batchId = z.uuid().parse((await params).batchId);
  const query = QuerySchema.parse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  return ok(await listRows(ctx, batchId, query.status, query.page));
});
