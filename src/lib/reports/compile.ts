/**
 * RPT-1 compiler. A validated spec becomes one call to the SECURITY INVOKER function
 * run_report(p jsonb) (migration 0018), made with the caller's session so RLS applies (RPT-2).
 *
 * Why a database function instead of query-builder calls: PostgREST cannot express GROUP BY,
 * date_trunc buckets or sum/avg over the views without enabling aggregates for every table. The
 * function builds the SQL itself with format('%I') from an allow-list it owns, so identifiers can
 * never come from the question or the model, and every value stays in the jsonb parameter ($1)
 * instead of the SQL text. This module only normalizes the spec; it never produces SQL.
 */
import {
  ALLOWED_FIELDS,
  fieldLabel,
  SpecSchema,
  VIEW_LABELS,
  type ReportSpec,
  type ReportSpecInput,
} from "./spec";

export interface CompiledReport {
  fn: "run_report";
  args: { p: Record<string, unknown> };
}

/** Validates and normalizes: fixed key order, defaults applied, no unknown keys. */
export function compile(input: ReportSpecInput): CompiledReport {
  const spec = SpecSchema.parse(input);
  const p: Record<string, unknown> = {
    view: spec.view,
    metric:
      spec.metric.fn === "count"
        ? { fn: "count" }
        : { fn: spec.metric.fn, field: spec.metric.field },
    filters: spec.filters.map((f) => ({
      field: f.field,
      op: f.op,
      value: f.value,
    })),
    limit: spec.limit,
  };
  if (spec.groupBy?.length) p.groupBy = [...spec.groupBy];
  if (spec.timeBucket)
    p.timeBucket = { field: spec.timeBucket.field, unit: spec.timeBucket.unit };
  if (spec.orderBy) p.orderBy = { ...spec.orderBy };
  return { fn: "run_report", args: { p } };
}

const OP_WORDS: Record<string, string> = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  gte: "on or after",
  lte: "on or before",
  between: "between",
  contains: "contains",
};
const NUMBER_OP_WORDS: Record<string, string> = {
  gte: "at least",
  lte: "at most",
};

function valueText(v: unknown): string {
  if (Array.isArray(v)) return v.map(String).join(", ");
  return String(v);
}

/** "Showing: count of employees, grouped by department, status is active". */
export function describe(spec: ReportSpec): string {
  const fields = ALLOWED_FIELDS[spec.view];
  const what = VIEW_LABELS[spec.view];
  const metric =
    spec.metric.fn === "count"
      ? `count of ${what}`
      : spec.metric.fn === "count_distinct"
        ? `number of different ${fieldLabel(spec.view, spec.metric.field as string).toLowerCase()} values in ${what}`
        : `${spec.metric.fn === "sum" ? "total" : "average"} ${fieldLabel(spec.view, spec.metric.field as string).toLowerCase()} of ${what}`;
  const parts = [metric];
  if (spec.groupBy?.length)
    parts.push(
      `grouped by ${spec.groupBy.map((g) => fieldLabel(spec.view, g).toLowerCase()).join(" and ")}`,
    );
  if (spec.timeBucket)
    parts.push(
      `per ${spec.timeBucket.unit} of ${fieldLabel(spec.view, spec.timeBucket.field).toLowerCase()}`,
    );
  for (const f of spec.filters) {
    const def = fields[f.field];
    const op =
      def?.type === "number"
        ? (NUMBER_OP_WORDS[f.op] ?? OP_WORDS[f.op])
        : OP_WORDS[f.op];
    const value =
      f.op === "between" && Array.isArray(f.value)
        ? `${f.value[0]} and ${f.value[1]}`
        : valueText(f.value).replace(/_/g, " ");
    parts.push(
      `${fieldLabel(spec.view, f.field).toLowerCase()} ${op} ${value}`,
    );
  }
  return `Showing: ${parts.join(", ")}`;
}
