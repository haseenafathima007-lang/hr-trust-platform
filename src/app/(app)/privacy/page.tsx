import {
  AccessSummaryLine,
  AccessTimeline,
} from "@/components/privacy/AccessTimeline";
import { YourDataPanel } from "@/components/privacy/YourDataPanel";
import { pageEmployeeContext } from "@/lib/employees/context";
import {
  AccessLogQuerySchema,
  getAccessLog,
  orgRetention,
} from "@/lib/privacy/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Who viewed my data" };

/** PRV-4: the signed-in employee's own "Who viewed my data" page, plus the data notice. */
export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageEmployeeContext();
  const parsed = AccessLogQuerySchema.safeParse(await searchParams);
  const query = parsed.success ? parsed.data : AccessLogQuerySchema.parse({});
  const [log, retention] = await Promise.all([
    getAccessLog(ctx, ctx.employeeId, query),
    orgRetention(ctx),
  ]);
  return (
    <main>
      <h1 className="text-2xl font-semibold">Who viewed my data</h1>
      <p className="mt-1 mb-4 text-slate-600">
        Everyone who looked at, revealed or exported your details, and every
        blocked attempt.
      </p>
      <AccessSummaryLine summary={log.summary} />
      <AccessTimeline
        entries={log.entries}
        filter={query.filter}
        basePath="/privacy"
        nextBefore={log.nextBefore}
        isSelf
        paged={!!query.before}
      />
      <YourDataPanel retention={retention} />
    </main>
  );
}
