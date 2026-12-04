import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { UndoButton } from "@/components/ingest/UndoButton";
import { PageHeader } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { MERGE_ACTION_LABELS } from "@/lib/ingest/labels";
import { getEmployeeHistory } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Record history" };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export default async function EmployeeHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageIngestContext();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const history = await getEmployeeHistory(ctx, id.data).catch(() =>
    notFound(),
  );
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href="/review"
          className="inline-flex min-h-11 items-center underline"
        >
          ← Review queue
        </Link>
      </p>
      <PageHeader
        title={`${history.employee.full_name}: record history`}
        description="Every import merge into this record. The newest merge can be undone."
      />
      {history.entries.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6">
          No import history for this record.
        </p>
      ) : (
        <ol className="space-y-3">
          {history.entries.map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4"
            >
              <div>
                <p className="font-medium">
                  {MERGE_ACTION_LABELS[e.action] ?? e.action}
                </p>
                <p className="text-sm text-slate-600">
                  {dateFormat.format(new Date(e.createdAt))}
                  {e.actorName ? ` · by ${e.actorName}` : ""}
                </p>
              </div>
              {e.undoable ? <UndoButton mergeId={e.id} /> : null}
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
