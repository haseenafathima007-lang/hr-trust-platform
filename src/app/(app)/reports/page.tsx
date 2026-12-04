import { PageHeader } from "@/components/ingest/ui";
import { ReportsClient } from "@/components/reports/ReportsClient";
import { istToday } from "@/lib/approvals/dates";
import { pageEmployeeContext } from "@/lib/employees/context";
import { presetsFor } from "@/lib/reports/presets";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Reports" };

/** RPT-1..5: ask in plain language, or pick a preset. Answers respect what your role can see. */
export default async function ReportsPage() {
  const ctx = await pageEmployeeContext();
  const presets = presetsFor(ctx.role, istToday(), ctx.employeeId).map((p) => ({
    id: p.id,
    label: p.label,
  }));
  return (
    <main>
      <PageHeader
        title="Reports"
        description="Ask a question in plain language. Answers use only what your role can see, and never salary, identity, bank or contact details."
      />
      <ReportsClient presets={presets} />
    </main>
  );
}
