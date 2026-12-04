import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ResolveForm } from "@/components/ingest/ResolveForm";
import { PageHeader } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { getReviewItem } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Review item" };

export default async function ReviewItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageIngestContext();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const item = await getReviewItem(ctx, id.data).catch(() => notFound());
  const conflicts = item.rows.filter((r) => r.conflict).length;
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href={`/review?batch=${item.batchId}`}
          className="inline-flex min-h-11 items-center underline"
        >
          ← Review queue
        </Link>
      </p>
      <PageHeader
        title={item.personName ?? "Unnamed row"}
        description={
          <>
            {item.candidateName ? (
              <>
                Possible match:{" "}
                <Link
                  href={`/employees/${item.candidateEmployeeId}/history`}
                  className="underline"
                >
                  {item.candidateName}
                </Link>
              </>
            ) : (
              "No existing employee matched this row."
            )}
            {item.score !== null
              ? ` · score ${Math.round(item.score * 100)}%`
              : ""}
            {` · ${conflicts} conflicting field${conflicts === 1 ? "" : "s"}`}
            {item.status !== "open" ? ` · resolved (${item.resolution})` : ""}
          </>
        }
      />
      <ResolveForm
        itemId={item.id}
        batchId={item.batchId}
        rows={item.rows}
        canLink={!!item.candidateEmployeeId}
        open={item.status === "open"}
      />
    </main>
  );
}
