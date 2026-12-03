import type { ReactNode } from "react";
import Link from "next/link";
import { BATCH_STATUS_LABELS } from "@/lib/ingest/labels";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description ? (
          <p className="mt-1 text-slate-600">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function ButtonLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 font-medium text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
    >
      {children}
    </Link>
  );
}

const STATUS_STYLES: Record<string, string> = {
  completed: "bg-emerald-100 text-emerald-900",
  review: "bg-amber-100 text-amber-900",
  failed: "bg-red-100 text-red-900",
  mapping: "bg-sky-100 text-sky-900",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${STATUS_STYLES[status] ?? "bg-slate-200 text-slate-800"}`}
    >
      {BATCH_STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">{value}</dd>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function ErrorText({
  children,
  id,
}: {
  children: ReactNode;
  id?: string;
}) {
  return (
    <p id={id} role="alert" className="mt-2 text-sm text-red-700">
      <span aria-hidden="true">⚠ </span>
      {children}
    </p>
  );
}
