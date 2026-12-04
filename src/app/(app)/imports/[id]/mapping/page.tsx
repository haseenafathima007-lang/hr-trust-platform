import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { MappingForm } from "@/components/ingest/MappingForm";
import { PageHeader } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import { getBatch, getProposedMapping } from "@/lib/ingest/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Check column mapping" };

export default async function MappingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageIngestContext();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const batch = await getBatch(ctx, id.data).catch(() => notFound());
  if (batch.status !== "mapping") redirect(`/imports/${id.data}`);
  const view = await getProposedMapping(ctx, id.data);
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
        title="Check column mapping"
        description="Pick the employee field for each column, or Ignore it. Sample values are masked: 9 is any digit, A or a any letter."
      />
      <MappingForm
        batchId={id.data}
        files={view.files}
        initial={view.mapping}
        scanFiles={view.scanFiles}
      />
    </main>
  );
}
