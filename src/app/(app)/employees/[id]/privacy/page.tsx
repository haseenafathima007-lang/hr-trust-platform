import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import {
  AccessSummaryLine,
  AccessTimeline,
} from "@/components/privacy/AccessTimeline";
import { pageEmployeeContext } from "@/lib/employees/context";
import { AppError } from "@/lib/http";
import { AccessLogQuerySchema, getAccessLog } from "@/lib/privacy/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Access log" };

/** PRV-4 for HR and admins: one employee's access log. */
export default async function EmployeePrivacyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await pageEmployeeContext();
  const { id } = await params;
  if (id === ctx.employeeId) redirect("/privacy");
  if (ctx.role !== "hr" && ctx.role !== "admin") notFound();
  const parsed = AccessLogQuerySchema.safeParse(await searchParams);
  const query = parsed.success ? parsed.data : AccessLogQuerySchema.parse({});
  if (!z.uuid().safeParse(id).success) notFound();
  // Only the name: opening the log must not itself add a "viewed" entry for the employee.
  const { data: profile } = await ctx.supabase
    .from("employees")
    .select("id,full_name")
    .eq("id", id)
    .maybeSingle();
  if (!profile) notFound();
  const log = await getAccessLog(ctx, id, query).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href={`/employees/${profile.id}`}
          className="inline-flex min-h-11 items-center underline"
        >
          ← {profile.full_name}
        </Link>
      </p>
      <h1 className="text-2xl font-semibold">
        Access log: {profile.full_name}
      </h1>
      <p className="mt-1 mb-4 text-slate-600">
        The employee sees the same entries on their own privacy page.
      </p>
      <AccessSummaryLine summary={log.summary} />
      <AccessTimeline
        entries={log.entries}
        filter={query.filter}
        basePath={`/employees/${profile.id}/privacy`}
        nextBefore={log.nextBefore}
        isSelf={false}
        paged={!!query.before}
      />
    </main>
  );
}
