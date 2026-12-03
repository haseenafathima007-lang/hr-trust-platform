import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { getBatch } from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

type Params = { params: Promise<{ batchId: string }> };

/** GET /api/imports/:batchId: status, stats and files. */
export const GET = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireIngestContext();
    const batchId = z.uuid().parse((await params).batchId);
    const batch = await getBatch(ctx, batchId);
    return ok({
      id: batch.id,
      status: batch.status,
      stats: batch.stats,
      createdAt: batch.createdAt,
      completedAt: batch.completedAt,
      files: batch.files.map(({ id, fileName, kind, mimeType }) => ({
        id,
        fileName,
        kind,
        mimeType,
      })),
    });
  },
);
