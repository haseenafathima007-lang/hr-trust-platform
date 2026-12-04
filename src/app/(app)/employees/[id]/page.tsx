import Link from "next/link";
import { notFound } from "next/navigation";
import { PostButton } from "@/components/employees/ActionButtons";
import { ChangeRequestButton } from "@/components/employees/ChangeRequestButton";
import { FreshnessBadge } from "@/components/employees/FreshnessBadge";
import { InlineEdit } from "@/components/employees/InlineEdit";
import { RevealButton } from "@/components/employees/RevealButton";
import { OffboardButton } from "@/components/privacy/OffboardButton";
import { istToday } from "@/lib/approvals/dates";
import { pageEmployeeContext } from "@/lib/employees/context";
import { getProfile, type ProfileField } from "@/lib/employees/service";
import { AppError } from "@/lib/http";
import { getOffboarding, orgRetention } from "@/lib/privacy/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Employee profile" };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

/** Anchors used by payroll "Fix" links (/employees/[id]#bank, #salary). */
const SECTION_ANCHORS: Record<string, string> = {
  Work: "work",
  Contact: "contact",
  "Identity and Bank": "bank",
  Salary: "salary",
};

function sourceLine(f: ProfileField): string | null {
  // "never verified" only for fields that are tracked for freshness (employee code and manager are not).
  const unverified = f.value && f.freshness !== null ? "never verified" : null;
  const parts = [
    f.source?.label,
    f.verifiedAt
      ? `verified ${dateFormat.format(new Date(f.verifiedAt))}`
      : unverified,
  ];
  const text = parts.filter(Boolean).join(" · ");
  return text || null;
}

function freshnessText(f: number | null) {
  if (f === null) return null;
  if (f >= 1) return "Up to date";
  if (f <= 0) return "Needs checking";
  return `Ageing (${Math.round(f * 100)}%)`;
}

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await pageEmployeeContext();
  const { id } = await params;
  const profile = await getProfile(ctx, id).catch((e: unknown) => {
    if (e instanceof AppError && (e.status === 404 || e.status === 422))
      notFound();
    if (e && typeof e === "object" && "issues" in e) notFound();
    throw e;
  });
  const staff = ctx.role === "hr" || ctx.role === "admin";
  const [offboarding, retention] = staff
    ? await Promise.all([getOffboarding(ctx, profile.id), orgRetention(ctx)])
    : [null, null];
  return (
    <main>
      {ctx.role !== "employee" ? (
        <p className="mb-2 text-sm">
          <Link
            href="/employees"
            className="inline-flex min-h-11 items-center underline"
          >
            ← Employees
          </Link>
        </p>
      ) : null}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{profile.fullName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-slate-600">
            {profile.employeeCode ?? "No employee code"}
            {profile.status === "exited" ? " · Exited" : ""}
            <span>
              Record freshness: <FreshnessBadge score={profile.score} />
            </span>
          </p>
        </div>
        {staff ? (
          <div className="flex flex-wrap gap-3">
            <PostButton
              url="/api/freshness/nudge"
              body={{ employeeIds: [profile.id], force: true }}
              label="Send a nudge now"
              busyLabel="Sending…"
              done="Nudge sent if any field was stale."
              variant="secondary"
            />
            <Link
              href={`/employees/${profile.id}/history`}
              className="inline-flex min-h-11 items-center underline"
            >
              Import history
            </Link>
            {!profile.isSelf ? (
              <Link
                href={`/employees/${profile.id}/privacy`}
                className="inline-flex min-h-11 items-center underline"
              >
                Access log
              </Link>
            ) : null}
            {!profile.isSelf && retention && !offboarding?.accessRevokedAt ? (
              <OffboardButton
                employeeId={profile.id}
                employeeName={profile.fullName}
                retention={retention}
                today={istToday()}
                initialDate={offboarding?.exitDate}
              />
            ) : null}
          </div>
        ) : profile.isSelf ? (
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center underline"
          >
            Who viewed my data
          </Link>
        ) : null}
      </div>
      {offboarding ? (
        <p
          role="status"
          className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4"
        >
          {offboarding.anonymizedAt
            ? "Personal details were removed after the retention period."
            : offboarding.accessRevokedAt
              ? `Exited ${offboarding.exitDate}. Access was revoked; personal details will be removed on ${offboarding.anonymizeAfter}.`
              : `Leaving on ${offboarding.exitDate}. Access will be revoked that day; personal details will be removed on ${offboarding.anonymizeAfter}.`}
        </p>
      ) : null}

      <div className="space-y-6">
        {profile.sections.map((section) => (
          <section
            key={section.title}
            id={SECTION_ANCHORS[section.title]}
            aria-labelledby={`sec-${section.title}`}
            className="rounded-lg border border-slate-200 bg-white"
          >
            <h2
              id={`sec-${section.title}`}
              className="border-b border-slate-200 p-4 font-semibold"
            >
              {section.title}
            </h2>
            <dl className="divide-y divide-slate-100">
              {section.fields.map((f) => (
                <div
                  key={f.field}
                  className="p-4 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-4"
                >
                  <dt className="font-medium text-slate-700">{f.label}</dt>
                  <dd className="mt-1 sm:mt-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span
                        className={`break-words ${f.value ? "font-medium" : "text-slate-500"} ${f.masked ? "font-mono" : ""}`}
                      >
                        {f.value ?? "Not on file"}
                      </span>
                      {f.revealable || f.attemptable ? (
                        <RevealButton
                          employeeId={profile.id}
                          field={f.field}
                          label={f.label}
                          attempt={!!f.attemptable}
                        />
                      ) : null}
                      {f.changeRequestable && !f.pendingChange ? (
                        <ChangeRequestButton
                          employeeId={profile.id}
                          field={f.field}
                          label={f.label}
                        />
                      ) : null}
                      {f.pendingChange ? (
                        <span className="rounded bg-sky-100 px-2 py-0.5 text-sm text-sky-900">
                          Change waiting for HR
                        </span>
                      ) : null}
                      {f.editable ? (
                        <InlineEdit
                          employeeId={profile.id}
                          field={f.field}
                          label={f.label}
                          value={f.value}
                        />
                      ) : null}
                    </div>
                    {sourceLine(f) || f.freshness !== null ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {[sourceLine(f), freshnessText(f.freshness)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </main>
  );
}
