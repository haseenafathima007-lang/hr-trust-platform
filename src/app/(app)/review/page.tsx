import Link from "next/link";
import { z } from "zod";
import { PageHeader } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { listReviewItems } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Review queue" };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string }>;
}) {
  const ctx = await pageIngestContext();
  const batch = z.uuid().safeParse((await searchParams).batch);
  const items = await listReviewItems(ctx, {
    status: "open",
    batchId: batch.success ? batch.data : undefined,
  });
  return (
    <main>
      <PageHeader
        title="Review queue"
        description={
          batch.success ? (
            <>
              Open items for one import.{" "}
              <Link href="/review" className="underline">
                Show all imports
              </Link>
            </>
          ) : (
            "Rows the system was not sure about. Compare them with the existing record and decide."
          )
        }
      />
      {items.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          Nothing to review. 🎉
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-lg border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <Link
                  href={`/review/${item.id}`}
                  className="text-lg font-medium underline"
                >
                  {item.personName ?? "Unnamed row"}
                </Link>
                <span className="text-sm">
                  Match score:{" "}
                  <strong>
                    {item.score === null
                      ? "—"
                      : `${Math.round(item.score * 100)}%`}
                  </strong>
                </span>
                <span className="text-sm">
                  {item.conflicts.length} conflict
                  {item.conflicts.length === 1 ? "" : "s"}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {item.source
                  ? `${item.source.fileName}, row ${item.source.rowNumber}`
                  : "Unknown source"}
                {item.candidateName
                  ? ` · possible match: ${item.candidateName}`
                  : " · no existing match"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
