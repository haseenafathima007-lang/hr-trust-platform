import Link from "next/link";
import { ROLE_LABELS } from "@/lib/privacy/labels";
import type {
  AccessEntry,
  AccessFilter,
  AccessSummary,
} from "@/lib/privacy/service";

const dayFormat = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const timeFormat = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const FILTERS: { value: AccessFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "reveal", label: "Reveals" },
  { value: "export", label: "Exports" },
  { value: "denied", label: "Denied" },
];

const ACTION_TEXT: Record<AccessEntry["action"], string> = {
  view: "Viewed",
  reveal: "Revealed",
  export: "Exported",
  denied: "Blocked",
};

function BlockedIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="10" cy="10" r="7.5" />
      <path d="M4.7 4.7l10.6 10.6" />
    </svg>
  );
}

export function AccessSummaryLine({ summary }: { summary: AccessSummary }) {
  const n = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  return (
    <p
      className="rounded-lg border border-slate-200 bg-white p-4"
      role="status"
    >
      In the last 30 days: {n(summary.views, "view", "views")},{" "}
      {n(summary.reveals, "reveal", "reveals")},{" "}
      {n(summary.exports, "export", "exports")},{" "}
      {n(summary.denied, "blocked attempt", "blocked attempts")}.
    </p>
  );
}

/** PRV-4: access log grouped by day (India time), newest first. */
export function AccessTimeline({
  entries,
  filter,
  basePath,
  nextBefore,
  isSelf,
  paged,
}: {
  entries: AccessEntry[];
  filter: AccessFilter;
  basePath: string;
  nextBefore: number | null;
  isSelf: boolean;
  /** True when showing an older page (a `before` cursor is set). */
  paged: boolean;
}) {
  const days = new Map<string, AccessEntry[]>();
  for (const e of entries) {
    const day = dayFormat.format(new Date(e.when));
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  const href = (f: AccessFilter, before?: number) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("filter", f);
    if (before) q.set("before", String(before));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <section aria-labelledby="timeline-heading" className="mt-6">
      <h2 id="timeline-heading" className="text-lg font-semibold">
        {isSelf ? "Who looked at your data" : "Who looked at this record"}
      </h2>
      <nav
        aria-label="Filter the access log"
        className="mt-3 flex flex-wrap gap-2"
      >
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={href(f.value)}
            aria-current={f.value === filter ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium ${
              f.value === filter
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-300 bg-white"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {entries.length === 0 ? (
        <p className="mt-4 text-slate-600">
          {filter === "all"
            ? "Nobody has looked at this data yet."
            : "No entries match this filter."}
        </p>
      ) : (
        <div className="mt-4 space-y-5">
          {[...days].map(([day, rows]) => (
            <section key={day} aria-label={day}>
              <h3 className="text-sm font-semibold text-slate-600">{day}</h3>
              <ol className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {rows.map((e) => {
                  const blocked = e.action === "denied";
                  return (
                    <li
                      key={e.id}
                      className={`flex flex-wrap items-start gap-x-3 gap-y-1 p-4 ${blocked ? "bg-red-50" : ""}`}
                    >
                      <span className="w-16 shrink-0 text-sm text-slate-600">
                        {timeFormat.format(new Date(e.when))}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2">
                          {blocked ? (
                            <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-sm font-semibold text-red-900">
                              <BlockedIcon />
                              Blocked
                            </span>
                          ) : (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-sm font-medium text-slate-800">
                              {ACTION_TEXT[e.action]}
                            </span>
                          )}
                          <span className="font-medium">{e.field}</span>
                        </p>
                        <p className="mt-1 text-sm text-slate-700">
                          {blocked ? "Attempt by " : "By "}
                          <span className="font-medium">{e.actorName}</span>
                          {e.actorRole
                            ? ` (${ROLE_LABELS[e.actorRole] ?? e.actorRole})`
                            : ""}
                        </p>
                        {e.reason ? (
                          <p className="mt-1 text-sm break-words text-slate-600">
                            Reason: {e.reason}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-4">
        {nextBefore ? (
          <Link
            href={href(filter, nextBefore)}
            className="inline-flex min-h-11 items-center underline"
          >
            Older entries
          </Link>
        ) : null}
        {paged ? (
          <Link
            href={href(filter)}
            className="inline-flex min-h-11 items-center underline"
          >
            Back to newest
          </Link>
        ) : null}
      </div>
    </section>
  );
}
