import Link from "next/link";
import { UploadForm } from "@/components/ingest/UploadForm";
import { PageHeader } from "@/components/ingest/ui";
import { pageIngestContext } from "@/lib/ingest/context";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "New import" };

export default async function NewImportPage() {
  await pageIngestContext();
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
        title="New import"
        description="Add every spreadsheet and scanned form for this import. You will check the column mapping before anything is saved to employee records."
      />
      <UploadForm />
    </main>
  );
}
