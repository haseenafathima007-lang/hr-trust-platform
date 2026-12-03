import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { listReviewItems } from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

const QuerySchema = z.object({
  status: z.enum(["open", "resolved"]).default("open"),
  batchId: z.uuid().optional(),
});

/** GET /api/review?status=open&batchId=: review items with masked conflicts. */
export const GET = withHandler(async (request: Request) => {
  const ctx = await requireIngestContext("review_items");
  const query = QuerySchema.parse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  return ok({ items: await listReviewItems(ctx, query) });
});
