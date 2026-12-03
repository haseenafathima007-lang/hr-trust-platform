import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { undoMerge } from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ mergeId: string }> };

/** POST /api/merges/:mergeId/undo: restore the employee's state from before the merge. */
export const POST = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireIngestContext("review_items");
    const mergeId = z.uuid().parse((await params).mergeId);
    return ok(await undoMerge(ctx, mergeId));
  },
);
