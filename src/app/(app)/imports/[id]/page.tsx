import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  ButtonLink,
  PageHeader,
  StatTile,
  StatusBadge,
} from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { formatDuration } from "@/lib/ingest/labels";
import { getBatch } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Import summary" };

export default async function BatchSummaryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageIngestContext();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const batch = await getBatch(ctx, id.data).catch(() => notFound());
  const s = batch.stats;
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href="/imports"
          className="inline-flex min-h-11 items-center underline"
        >
          ← Imports
        </Link>
      </p>
      <PageHeader
        title="Import summary"
        description={<StatusBadge status={batch.status} />}
        action={
          batch.status === "mapping" ? (
            <ButtonLink href={`/imports/${batch.id}/mapping`}>
              Check column mapping
            </ButtonLink>
          ) : s && (s.open_review ?? 0) > 0 ? (
            <ButtonLink href={`/review?batch=${batch.id}`}>
              Open review queue ({s.open_review})
            </ButtonLink>
          ) : null
        }
      />
      {s ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile label="Rows read" value={s.rows_read} />
            <StatTile label="Employees created" value={s.created} />
            <StatTile
              label="Auto-linked"
              value={s.auto_linked}
              hint="Rows merged into a record automatically"
            />
            <StatTile
              label="Sent to review"
              value={s.in_review}
              hint={`${s.open_review ?? 0} still open`}
            />
            <StatTile label="Discarded" value={s.discarded} />
            <StatTile
              label="Errors"
              value={s.errors}
              hint="Rows with invalid or unreadable values"
            />
          </dl>
          <p className="mt-4 text-slate-700">
            Time taken: <strong>{formatDuration(s.duration_ms)}</strong>
          </p>
          <p className="mt-2">
            <Link href={`/review?batch=${batch.id}`} className="underline">
              View review items for this import
            </Link>
          </p>
        </>
      ) : batch.status === "failed" ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900"
        >
          This import failed. No partial employee merges were saved for the step
          that failed; start a new import to try again.
        </p>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white p-4">
          No results yet.
        </p>
      )}
      <section className="mt-8">
        <h2 className="mb-2 font-semibold">Files</h2>
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {batch.files.map((f) => (
            <li key={f.id} className="flex flex-wrap gap-2 p-3">
              <span className="font-medium">{f.fileName}</span>
              <span className="text-sm text-slate-600">
                {f.kind === "scan" ? "Scanned form (OCR)" : "Spreadsheet"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
