"use client";

import { useState } from "react";
import type { AskResponse } from "@/lib/reports/ask";
import { BarChart, formatValue, LineChart, type Series } from "./Charts";

type Answer = Extract<AskResponse, { refused: false }>;

const monthFmt = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dayFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function bucketLabel(iso: string | null, unit?: string): string {
  if (!iso) return "Not set";
  const d = new Date(`${iso}T00:00:00Z`);
  if (unit === "month") return monthFmt.format(d);
  if (unit === "quarter")
    return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
  return `Week of ${dayFmt.format(d)}`;
}

const prettify = (s: string) => s.replace(/_/g, " ");

/** RPT-4: number, table, bar or line, with the spec in plain words and a table toggle. */
export function ReportView({ answer }: { answer: Answer }) {
  const [asTable, setAsTable] = useState(answer.chart === "table");
  const { spec, result } = answer;
  const unit = spec.timeBucket?.unit;
  const valueLabel = answer.description
    .replace(/^Showing: /, "")
    .split(",")[0] as string;
  const labelOf = (r: Answer["result"]["rows"][number]) =>
    [
      ...r.groups.map(prettify),
      ...(spec.timeBucket ? [bucketLabel(r.bucket, unit)] : []),
    ].join(" · ") || "Total";

  let chart: React.ReactNode = null;
  if (answer.chart === "number") {
    const total = result.rows[0]?.value ?? 0;
    chart = (
      <p
        className="text-5xl font-semibold tabular-nums"
        aria-label={`${valueLabel}: ${formatValue(total)}`}
      >
        {formatValue(total)}
      </p>
    );
  } else if (answer.chart === "line" && spec.timeBucket) {
    const buckets = [...new Set(result.rows.map((r) => r.bucket))].sort();
    const labels = buckets.map((b) => bucketLabel(b, unit));
    const names = [
      ...new Set(
        result.rows.map(
          (r) => r.groups.map(prettify).join(" · ") || valueLabel,
        ),
      ),
    ];
    const series: Series[] = names.map((name) => ({
      name,
      points: result.rows
        .filter(
          (r) => (r.groups.map(prettify).join(" · ") || valueLabel) === name,
        )
        .map((r) => ({ label: bucketLabel(r.bucket, unit), value: r.value })),
    }));
    chart = (
      <LineChart
        title={answer.question}
        labels={labels}
        series={series}
        valueLabel={valueLabel}
        xLabel={unit ? `${unit[0]?.toUpperCase()}${unit.slice(1)}` : "Time"}
      />
    );
  } else if (answer.chart !== "table") {
    chart = (
      <BarChart
        title={answer.question}
        points={result.rows.map((r) => ({ label: labelOf(r), value: r.value }))}
        valueLabel={valueLabel}
      />
    );
  }

  const table = (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse text-sm">
        <caption className="sr-only">{answer.question}</caption>
        <thead>
          <tr>
            {result.columns.map((c) => (
              <th
                key={c}
                scope="col"
                className="border-b border-slate-300 p-2 text-left font-semibold"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100">
              {r.groups.map((g, j) => (
                <td key={j} className="p-2">
                  {prettify(g)}
                </td>
              ))}
              {spec.timeBucket ? (
                <td className="p-2">{bucketLabel(r.bucket, unit)}</td>
              ) : null}
              <td className="p-2 tabular-nums">{formatValue(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const empty =
    result.rows.length === 0 ||
    (answer.chart !== "number" && result.rows.every((r) => r.value === 0));
  return (
    <section
      aria-labelledby="result-heading"
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <h2 id="result-heading" className="text-lg font-semibold">
        {answer.question}
      </h2>
      <p className="mt-1 text-sm text-slate-600">{answer.description}</p>
      <div className="mt-4">
        {empty && answer.chart !== "number" ? (
          <p className="text-slate-600">
            No matching records for this question.
          </p>
        ) : asTable && answer.chart !== "number" ? (
          table
        ) : (
          (chart ?? table)
        )}
      </div>
      {answer.chart !== "number" && answer.chart !== "table" && !empty ? (
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          aria-pressed={asTable}
          className="mt-4 min-h-11 rounded-md border border-slate-400 px-3 text-sm font-medium"
        >
          {asTable ? "View as chart" : "View as table"}
        </button>
      ) : null}
    </section>
  );
}
