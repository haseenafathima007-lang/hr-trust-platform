import Link from "next/link";
import { ButtonLink, PageHeader, StatusBadge } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { listBatches } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Imports" };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export default async function ImportsPage() {
  const ctx = await pageIngestContext();
  const batches = await listBatches(ctx);
  return (
    <main>
      <PageHeader
        title="Imports"
        description="Upload messy HR files and turn them into one clean record per person."
        action={<ButtonLink href="/imports/new">New import</ButtonLink>}
      />
      {batches.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No imports yet. Start with “New import”.
        </p>
      ) : (
        <ul className="space-y-3">
          {batches.map((b) => (
            <li
              key={b.id}
              className="rounded-lg border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={
                    b.status === "mapping"
                      ? `/imports/${b.id}/mapping`
                      : `/imports/${b.id}`
                  }
                  className="font-medium underline"
                >
                  Import of {dateFormat.format(new Date(b.createdAt))}
                </Link>
                <StatusBadge status={b.status} />
                <span className="text-sm text-slate-600">
                  {b.fileCount} file{b.fileCount === 1 ? "" : "s"}
                </span>
              </div>
              {b.stats ? (
                <p className="mt-2 text-sm text-slate-700">
                  {b.stats.rows_read} rows read · {b.stats.created} created ·{" "}
                  {b.stats.auto_linked} auto-linked · {b.stats.in_review} sent
                  to review · {b.stats.discarded} discarded · {b.stats.errors}{" "}
                  errors
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
