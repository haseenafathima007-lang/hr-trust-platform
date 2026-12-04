import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoControls } from "@/components/demo/DemoControls";
import { PageHeader } from "@/components/ingest/ui";
import { demoEnabled } from "@/lib/demo";
import { pageEmployeeContext } from "@/lib/employees/context";

export const metadata: Metadata = {
  title: "Demo controls",
  robots: { index: false },
};

/** Hidden demo controls: only with DEMO_MODE=true, only for HR and admins (404 otherwise). */
export default async function DemoPage() {
  if (!demoEnabled()) notFound();
  await pageEmployeeContext(["hr", "admin"]);
  return (
    <main>
      <PageHeader
        title="Demo controls"
        description="For live demos only. Jobs run for this organization; fast-forward moves open leave requests 48 hours into the past."
      />
      <DemoControls outbox={process.env.NODE_ENV !== "production"} />
    </main>
  );
}
