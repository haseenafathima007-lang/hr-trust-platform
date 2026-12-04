import Link from "next/link";
import { notFound } from "next/navigation";
import { OverrideButton } from "@/components/payroll/OverrideButton";
import { StatTile } from "@/components/ingest/ui";
import { formatIst } from "@/lib/approvals/format";
import { pageEmployeeContext } from "@/lib/employees/context";
import { AppError } from "@/lib/http";
import { monthLabel } from "@/lib/payroll/period";
import { getCheck } from "@/lib/payroll/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Pre-payroll check" };

type FlagRow = Awaited<ReturnType<typeof getCheck>>["flags"][number];

function FlagTable({
  title,
  flags,
  canOverride,
}: {
  title: string;
  flags: FlagRow[];
  canOverride: boolean;
}) {
  if (flags.length === 0) return null;
  return (
    <section aria-labelledby={`h-${title}`} className="mt-8">
      <h2 id={`h-${title}`} className="mb-3 text-lg font-semibold">
        {title} ({flags.length})
      </h2>
      <ul className="space-y-3">
        {flags.map((f) => (
          <li
            key={f.id}
            className={`rounded-lg border bg-white p-4 ${f.resolved ? "border-slate-200" : f.severity === "critical" ? "border-red-300" : "border-amber-300"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {f.employeeName}
                  {f.employeeCode ? (
                    <span className="text-sm font-normal text-slate-600">
                      {" "}
                      · {f.employeeCode}
                    </span>
                  ) : null}
                </p>
                <p className="text-sm font-semibold">
                  <span aria-hidden="true">
                    {f.severity === "critical" ? "✕ " : "⚠ "}
                  </span>
                  {f.label}
                </p>
                <p className="mt-1 text-sm text-slate-700">{f.message}</p>
                {f.resolved ? (
                  <p className="mt-1 text-sm text-emerald-800">
                    <span aria-hidden="true">✓ </span>Overridden by{" "}
                    {f.overriddenByName ?? "HR"}: “{f.override_reason}”
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {f.fix_url ? (
                  <Link
                    href={f.fix_url}
                    className="inline-flex min-h-11 items-center px-2 underline"
                    aria-label={`Fix ${f.label} for ${f.employeeName}`}
                  >
                    Fix
                  </Link>
                ) : null}
                {canOverride && !f.resolved ? (
                  <OverrideButton
                    flagId={f.id}
                    label={f.label}
                    employeeName={f.employeeName}
                  />
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function CheckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageEmployeeContext(["payroll", "hr", "admin"]);
  const { id } = await params;
  const { check, flags, gate, exports } = await getCheck(ctx, id).catch(
    (e: unknown) => {
      if (e instanceof AppError && e.status === 404) notFound();
      if (e && typeof e === "object" && "issues" in e) notFound();
      throw e;
    },
  );
  const s = check.stats;
  const openCritical = flags.filter(
    (f) => f.severity === "critical" && !f.resolved,
  );
  const issues = new Set(openCritical.map((f) => f.issue_key ?? f.id)).size;
  const canOverride = ctx.role === "hr" || ctx.role === "admin";
  const blockedReason = !gate.verified
    ? "This check could not be verified. Run it again."
    : `Resolve or override the ${issues} critical issue${issues === 1 ? "" : "s"} first.`;
  return (
    <main>
      <p className="mb-2 text-sm">
        <Link
          href="/payroll"
          className="inline-flex min-h-11 items-center underline"
        >
          ← Payroll inputs
        </Link>
      </p>
      <h1 className="text-2xl font-semibold">
        Pre-payroll check: {monthLabel(check.period)}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Run {formatIst(check.created_at)}
      </p>

      {gate.ok ? (
        <p
          role="status"
          className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-lg font-semibold text-emerald-900"
        >
          <span aria-hidden="true">✓ </span>Ready to export
        </p>
      ) : (
        <p
          role="status"
          className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-lg font-semibold text-red-900"
        >
          <span aria-hidden="true">✕ </span>
          {gate.verified
            ? `${issues} critical issue${issues === 1 ? " blocks" : "s block"} export`
            : "This check could not be verified"}
        </p>
      )}

      {s ? (
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Employees" value={s.employees} />
          <StatTile label="Clean" value={s.clean} hint="No flags at all" />
          <StatTile
            label="Critical"
            value={s.critical}
            hint={`${s.critical_issues} issue${s.critical_issues === 1 ? "" : "s"}`}
          />
          <StatTile label="Warnings" value={s.warning} />
        </dl>
      ) : null}

      <section
        aria-labelledby="export-heading"
        className="mt-6 rounded-lg border border-slate-200 bg-white p-4"
      >
        <h2 id="export-heading" className="font-semibold">
          Export payroll inputs
        </h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {(["generic", "tally"] as const).map((format) =>
            gate.ok ? (
              <a
                key={format}
                href={`/api/payroll/checks/${check.id}/export?format=${format}`}
                className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 font-medium text-white"
              >
                {format === "generic" ? "Generic CSV" : "Tally CSV"}
              </a>
            ) : (
              <button
                key={format}
                type="button"
                disabled
                aria-describedby="export-blocked"
                title={blockedReason}
                className="min-h-11 cursor-not-allowed rounded-md bg-slate-300 px-4 font-medium text-slate-600"
              >
                {format === "generic" ? "Generic CSV" : "Tally CSV"}
              </button>
            ),
          )}
        </div>
        {gate.ok ? (
          <p className="mt-2 text-sm text-slate-600">
            Each export is logged against every employee in it.
          </p>
        ) : (
          <p id="export-blocked" className="mt-2 text-sm text-red-800">
            <span aria-hidden="true">⚠ </span>Export is disabled.{" "}
            {blockedReason}
          </p>
        )}
        {exports.length ? (
          <p className="mt-2 text-sm text-slate-600">
            Exported {exports.length} time{exports.length === 1 ? "" : "s"},
            last {formatIst(exports[0]!.created_at)}.
          </p>
        ) : null}
      </section>

      <FlagTable
        title="Critical"
        flags={flags.filter((f) => f.severity === "critical")}
        canOverride={canOverride}
      />
      <FlagTable
        title="Warnings"
        flags={flags.filter((f) => f.severity === "warning")}
        canOverride={canOverride}
      />
    </main>
  );
}
