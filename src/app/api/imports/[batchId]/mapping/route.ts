import { z } from "zod";
import { CanonicalFieldSchema } from "@/lib/ingest/canonical";
import { requireIngestContext } from "@/lib/ingest/context";
import {
  confirmMappingAndProcess,
  getProposedMapping,
} from "@/lib/ingest/service";
import { ok, withHandler } from "@/lib/http";

export const runtime = "nodejs";
// OCR and matching for a full batch can take a while.
export const maxDuration = 300;

type Params = { params: Promise<{ batchId: string }> };

/** GET: proposed mapping { mapping: { fileId: { header: field | null } }, source, files, scanFiles }. */
export const GET = withHandler(
  async (_request: Request, { params }: Params) => {
    const ctx = await requireIngestContext();
    const batchId = z.uuid().parse((await params).batchId);
    return ok(await getProposedMapping(ctx, batchId));
  },
);

const BodySchema = z.object({
  mapping: z.record(
    z.uuid(),
    z.record(z.string().max(500), CanonicalFieldSchema.nullable()),
  ),
});

/** PUT: confirm (or edit) the mapping, then process the batch. Returns the batch stats. */
export const PUT = withHandler(async (request: Request, { params }: Params) => {
  const ctx = await requireIngestContext();
  const batchId = z.uuid().parse((await params).batchId);
  const body = BodySchema.parse(await request.json());
  const stats = await confirmMappingAndProcess(ctx, batchId, body.mapping);
  return ok({ batchId, stats });
});
