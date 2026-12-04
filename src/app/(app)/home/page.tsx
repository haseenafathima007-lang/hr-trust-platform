import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { FreshnessBadge } from "@/components/employees/FreshnessBadge";
import { DecisionControls } from "@/components/leave/DecisionControls";
import { StatusChip } from "@/components/leave/StatusChip";
import { RunCheckForm } from "@/components/payroll/RunCheckForm";
import { formatDate, formatRange, plural } from "@/lib/approvals/format";
import { getSession } from "@/lib/auth/session";
import {
  employeeDashboard,
  managerDashboard,
  payrollDashboard,
  staffDashboard,
} from "@/lib/dashboard/service";
import { createServerClient } from "@/lib/db/server";
import {
  getFreshnessSummary,
  type EmployeeContext,
} from "@/lib/employees/service";
import { FIELD_LABELS } from "@/lib/ingest/labels";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Home" };

/** One dashboard tile; the whole tile links to its page. Empty values show `empty` instead. */
function Tile({
  label,
  value,
  hint,
  href,
  empty,
}: {
  label: string;
  value: ReactNode | null;
  hint?: string;
  href?: string;
  empty?: string;
}) {
  const body = (
    <>
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">
        {value ?? (
          <span className="text-base font-normal text-slate-600">
            {empty ?? "No data yet"}
          </span>
        )}
      </dd>
      {hint ? <p className="mt-1 text-xs text-slate-600">{hint}</p> : null}
    </>
  );
  const box = "block h-full rounded-lg border border-slate-200 bg-white p-4";
  return (
    <div>
      {href ? (
        <Link href={href} className={`${box} hover:border-slate-400`}>
          {body}
        </Link>
      ) : (
        <div className={box}>{body}</div>
      )}
    </div>
  );
}

const minutesText = (m: number | null) =>
  m === null
    ? null
    : m < 60
      ? `${Math.round(m)} min`
      : m < 2880
        ? `${Math.round((m / 60) * 10) / 10} h`
        : `${Math.round(m / 1440)} d`;

async function StaffHome({
  ctx,
  admin,
}: {
  ctx: EmployeeContext;
  admin: boolean;
}) {
  const [d, freshness] = await Promise.all([
    staffDashboard(ctx),
    getFreshnessSummary(ctx, 10),
  ]);
  const p = d.payroll;
  return (
    <>
      <section aria-labelledby="overview" className="mt-6">
        <h2 id="overview" className="mb-3 text-lg font-semibold">
          Overview
        </h2>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label="Headcount"
            value={d.headcount || null}
            hint="Active employees"
            href="/employees"
            empty="No active employees"
          />
          <Tile
            label="Org freshness score"
            value={d.headcount ? d.freshnessScore : null}
            hint="Mean of active records, out of 100"
            href="/employees"
          />
          <Tile
            label="Pending approvals"
            value={d.pendingApprovals}
            hint="Leave waiting for a decision"
            href="/leave/team"
          />
          <Tile
            label="Median approval time (30 days)"
            value={minutesText(d.medianApprovalMinutes)}
            hint={
              d.decidedLast30
                ? `${d.autoApprovedPct ?? 0}% auto-approved · ${plural(d.decidedLast30, "decision")}`
                : undefined
            }
            href="/leave/team"
            empty="No decisions in 30 days"
          />
          <Tile
            label="Open review items"
            value={d.openReview}
            hint="Import rows waiting for HR"
            href="/review"
          />
          <Tile
            label={
              p ? `Last payroll check (${p.period})` : "Last payroll check"
            }
            value={
              p
                ? p.ready
                  ? "Ready"
                  : `${plural(p.openIssues, "critical issue")}`
                : null
            }
            hint={
              p
                ? `${p.criticalIssues} critical, ${p.warning} warnings found`
                : undefined
            }
            href={p ? `/payroll/checks/${p.id}` : "/payroll"}
            empty="No check run yet"
          />
          <Tile
            label="Unauthorized views blocked (30 days)"
            value={d.deniedLast30}
            hint="Denied attempts in the access log"
            href={admin ? "/admin/integrity" : undefined}
          />
          <Tile
            label="Reports"
            value="Ask"
            hint="Questions in plain language"
            href="/reports"
          />
        </dl>
      </section>
      {freshness.stalest.length ? (
        <section aria-labelledby="stalest" className="mt-8">
          <h2 id="stalest" className="mb-2 text-lg font-semibold">
            Stalest records
          </h2>
          <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {freshness.stalest.map((r) => (
              <li
                key={r.employeeId}
                className="flex flex-wrap items-center justify-between gap-2 p-3"
              >
                <Link
                  href={`/employees/${r.employeeId}`}
                  className="inline-flex min-h-11 items-center underline"
                >
                  {r.name}
                </Link>
                <FreshnessBadge score={r.score} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}

async function ManagerSection({ ctx }: { ctx: EmployeeContext }) {
  const { pending, away } = await managerDashboard(ctx);
  return (
    <>
      <section aria-labelledby="team-pending" className="mt-6">
        <h2 id="team-pending" className="mb-3 text-lg font-semibold">
          Waiting for you ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4">
            Nothing waiting for you.
          </p>
        ) : (
          <ul className="space-y-3">
            {pending.map((r) => (
              <li
                key={r.id}
                className="rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/leave/${r.id}`}
                    className="font-medium underline"
                  >
                    {r.employee_name}: {r.leave_type}
                  </Link>
                  <StatusChip status={r.status} />
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {formatRange(r.start_date, r.end_date)} ·{" "}
                  {plural(Number(r.days), "working day")}
                </p>
                <DecisionControls
                  requestId={r.id}
                  employeeName={r.employee_name}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="team-away" className="mt-6">
        <h2 id="team-away" className="mb-3 text-lg font-semibold">
          On leave this week ({formatDate(away.week.start)} –{" "}
          {formatDate(away.week.end)})
        </h2>
        {away.requests.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4">
            Nobody you manage is on leave this week.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {away.requests.map((r) => (
              <li key={r.id} className="p-3">
                <span className="font-medium">{r.employeeName}</span>
                <span className="text-sm text-slate-600">
                  {" "}
                  · {r.leaveType}, {formatRange(r.start_date, r.end_date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function MySection({ ctx }: { ctx: EmployeeContext }) {
  const d = await employeeDashboard(ctx);
  return (
    <section aria-labelledby="mine" className="mt-6">
      <h2 id="mine" className="mb-3 text-lg font-semibold">
        Your leave and record
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {d.balances.length ? (
          d.balances.map((b) => (
            <Tile
              key={b.code}
              label={`${b.name} left`}
              value={b.balance}
              hint="Days this year"
              href="/leave"
            />
          ))
        ) : (
          <Tile
            label="Leave balance"
            value={null}
            empty="No balances set"
            href="/leave"
          />
        )}
      </dl>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="font-semibold">Pending requests</h3>
          {d.pending.length === 0 ? (
            <p className="mt-1 text-slate-600">
              No requests waiting for a decision.
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {d.pending.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/leave/${r.id}`}
                    className="inline-flex min-h-11 items-center underline"
                  >
                    {formatRange(r.start_date, r.end_date)} ·{" "}
                    {plural(Number(r.days), "day")}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="font-semibold">Details to check</h3>
          {d.nudges.length === 0 ? (
            <p className="mt-1 text-slate-600">
              Your record is up to date. Nothing to confirm.
            </p>
          ) : (
            <ul className="mt-2 list-disc pl-5">
              {d.nudges.map((x) => (
                <li key={x.id}>
                  {FIELD_LABELS[x.field_name as keyof typeof FIELD_LABELS] ??
                    x.field_name}
                  : use the link we sent you, or{" "}
                  <Link href="/me" className="underline">
                    update your profile
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm">
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center underline"
            >
              Who viewed my data
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}

async function PayrollSection({ ctx }: { ctx: EmployeeContext }) {
  const { check, nextPeriod } = await payrollDashboard(ctx);
  return (
    <section aria-labelledby="payroll-home" className="mt-6">
      <h2 id="payroll-home" className="mb-3 text-lg font-semibold">
        Payroll inputs
      </h2>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Tile
          label={check ? `Last check (${check.period})` : "Last check"}
          value={
            check
              ? check.ready
                ? "Ready to export"
                : plural(check.openIssues, "critical issue")
              : null
          }
          hint={
            check
              ? `${check.criticalIssues} critical, ${check.warning} warnings found`
              : undefined
          }
          href={check ? `/payroll/checks/${check.id}` : "/payroll"}
          empty="No check run yet"
        />
      </dl>
      <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="mb-2 font-semibold">Next period</h3>
        <RunCheckForm defaultPeriod={nextPeriod} />
      </div>
    </section>
  );
}

/** DSH-1..3: role-specific home. */
export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  const ctx: EmployeeContext = {
    supabase: await createServerClient(),
    orgId: session.orgId,
    employeeId: session.employeeId,
    role: session.role,
  };
  return (
    <main>
      <h1 className="text-2xl font-semibold">
        Signed in as {session.name} ({session.role})
      </h1>
      {session.role === "hr" || session.role === "admin" ? (
        <StaffHome ctx={ctx} admin={session.role === "admin"} />
      ) : null}
      {session.role === "manager" ? <ManagerSection ctx={ctx} /> : null}
      {session.role === "payroll" ? <PayrollSection ctx={ctx} /> : null}
      {session.role !== "hr" && session.role !== "admin" ? (
        <MySection ctx={ctx} />
      ) : null}
    </main>
  );
}
