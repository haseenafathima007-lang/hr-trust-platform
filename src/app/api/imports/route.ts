import { z } from "zod";
import { requireIngestContext } from "@/lib/ingest/context";
import { createBatch } from "@/lib/ingest/service";
import {
  MAX_FILE_BYTES,
  MAX_FILES,
  extensionOf,
  validateUploads,
} from "@/lib/ingest/upload";
import { fail, ok, withHandler } from "@/lib/http";
import { enforce, ipKey, keysOf } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** POST /api/imports: multipart field "files" (repeatable). Returns { batchId }. */
export const POST = withHandler(async (request: Request) => {
  const ctx = await requireIngestContext();
  enforce(
    "importUpload",
    keysOf(ipKey(request.headers), `user:${ctx.employeeId}`),
  );
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("VALIDATION_FAILED", "Expected multipart form data.", 422);
  }
  const files = z
    .array(z.instanceof(File))
    .max(MAX_FILES + 1)
    .parse(form.getAll("files").filter((f) => f instanceof File));
  const heads = await Promise.all(
    files.map(async (f) => new Uint8Array(await f.slice(0, 8).arrayBuffer())),
  );
  // Workbooks are read whole (≤ 10 MB) to refuse macro-enabled files renamed to .xlsx.
  const bodies = await Promise.all(
    files.map(async (f) =>
      extensionOf(f.name) === "xlsx" && f.size <= MAX_FILE_BYTES
        ? new Uint8Array(await f.arrayBuffer())
        : undefined,
    ),
  );
  const issues = validateUploads(
    files.map((f, i) => ({
      name: f.name,
      size: f.size,
      head: heads[i],
      bytes: bodies[i],
    })),
  );
  if (issues.length)
    return fail(
      "VALIDATION_FAILED",
      "One or more files were rejected.",
      422,
      issues.map(({ index, code, message }) => ({ index, code, message })),
    );
  return ok(await createBatch(ctx, files), 201);
});
