import Link from "next/link";
import { redirect } from "next/navigation";
import { FreshnessBadge } from "@/components/employees/FreshnessBadge";
import { StatTile } from "@/components/ingest/ui";
import { getSession } from "@/lib/auth/session";
import { createServerClient } from "@/lib/db/server";
import { getFreshnessSummary } from "@/lib/employees/service";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  const staff = session.role === "hr" || session.role === "admin";
  const summary = staff
    ? await getFreshnessSummary(
        {
          supabase: await createServerClient(),
          orgId: session.orgId,
          employeeId: session.employeeId,
          role: session.role,
        },
        10,
      )
    : null;
  return (
    <main>
      <h1 className="text-2xl font-semibold">
        Signed in as {session.name} ({session.role})
      </h1>
      {summary ? (
        <section aria-labelledby="freshness-heading" className="mt-6">
          <h2 id="freshness-heading" className="mb-3 text-lg font-semibold">
            Data freshness
          </h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile
              label="Org freshness score"
              value={summary.orgScore}
              hint="Mean of active employees, out of 100"
            />
            <StatTile label="Fresh (80+)" value={summary.distribution.fresh} />
            <StatTile
              label="Ageing (50–79)"
              value={summary.distribution.ageing}
            />
            <StatTile
              label="Stale (under 50)"
              value={summary.distribution.stale}
            />
          </dl>
          <h3 className="mt-6 mb-2 font-semibold">Stalest records</h3>
          <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {summary.stalest.map((r) => (
              <li
                key={r.employeeId}
                className="flex flex-wrap items-center justify-between gap-2 p-3"
              >
                <Link href={`/employees/${r.employeeId}`} className="underline">
                  {r.name}
                </Link>
                <FreshnessBadge score={r.score} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </main>
  );
}
