import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { ResolveSchema, resolveReview } from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ itemId: string }> };

/** POST /api/review/:itemId/resolve { resolution, fieldChoices? }. */
export const POST = withHandler(
  async (request: Request, { params }: Params) => {
    const ctx = await requireIngestContext("review_items");
    const itemId = z.uuid().parse((await params).itemId);
    const body = ResolveSchema.parse(await request.json());
    return ok(await resolveReview(ctx, itemId, body));
  },
);
