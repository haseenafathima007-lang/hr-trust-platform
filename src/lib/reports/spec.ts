/**
 * RPT-1 query spec (ADR-003). The model and the presets produce this JSON; it is validated here and
 * again inside the database (report_sql, migration 0018), which owns the identifier allow-list.
 * ALLOWED_FIELDS lists exactly the columns of the reporting views (DATA_MODEL §9); an integration
 * test checks it against report_fields(). Pure module.
 */
import { z } from "zod";

export const VIEWS = ["employees", "leave", "attendance"] as const;
export type ReportView = (typeof VIEWS)[number];
export type FieldType = "text" | "date" | "number" | "enum";

export interface FieldDef {
  type: FieldType;
  label: string;
  /** Allowed values for enum fields (shown to the model, used by the mock parser). */
  values?: readonly string[];
}

const LEAVE_STATUSES = [
  "submitted",
  "auto_approved",
  "pending",
  "escalated",
  "approved",
  "rejected",
  "cancelled",
] as const;

export const ALLOWED_FIELDS: Record<ReportView, Record<string, FieldDef>> = {
  employees: {
    id: { type: "text", label: "Employee" },
    department: { type: "text", label: "Department" },
    designation: { type: "text", label: "Designation" },
    location: { type: "text", label: "Location" },
    status: { type: "enum", label: "Status", values: ["active", "exited"] },
    date_of_joining: { type: "date", label: "Date of joining" },
    date_of_exit: { type: "date", label: "Date of exit" },
    manager_id: { type: "text", label: "Manager" },
  },
  leave: {
    employee_id: { type: "text", label: "Employee" },
    department: { type: "text", label: "Department" },
    leave_type_code: {
      type: "enum",
      label: "Leave type",
      values: ["CL", "SL", "EL", "LOP"],
    },
    start_date: { type: "date", label: "Start date" },
    end_date: { type: "date", label: "End date" },
    days: { type: "number", label: "Days" },
    status: { type: "enum", label: "Status", values: LEAVE_STATUSES },
    created_at: { type: "date", label: "Requested on" },
    decided_at: { type: "date", label: "Decided on" },
  },
  attendance: {
    employee_id: { type: "text", label: "Employee" },
    department: { type: "text", label: "Department" },
    date: { type: "date", label: "Date" },
    status: {
      type: "enum",
      label: "Attendance",
      values: [
        "present",
        "absent",
        "half_day",
        "leave",
        "holiday",
        "weekly_off",
      ],
    },
  },
};

export const VIEW_LABELS: Record<ReportView, string> = {
  employees: "employees",
  leave: "leave requests",
  attendance: "attendance records",
};

export const OPS = [
  "eq",
  "neq",
  "in",
  "gte",
  "lte",
  "between",
  "contains",
] as const;
export type FilterOp = (typeof OPS)[number];

/** Operators each field type accepts (mirrored in report_sql). */
export const OPS_FOR_TYPE: Record<FieldType, readonly FilterOp[]> = {
  text: ["eq", "neq", "in", "contains"],
  enum: ["eq", "neq", "in"],
  date: ["eq", "neq", "gte", "lte", "between", "in"],
  number: ["eq", "neq", "gte", "lte", "between", "in"],
};

const Scalar = z.union([z.string().max(100), z.number().finite()]);

export const FilterSchema = z.object({
  field: z.string().max(40),
  op: z.enum(OPS),
  value: z.union([
    Scalar,
    z.array(z.string().max(100)).min(1).max(50),
    z.tuple([z.string().max(100), z.string().max(100)]),
  ]),
});

const BaseSpec = z.object({
  view: z.enum(VIEWS),
  metric: z.object({
    fn: z.enum(["count", "count_distinct", "sum", "avg"]),
    field: z.string().max(40).optional(),
  }),
  filters: z.array(FilterSchema).max(6).default([]),
  groupBy: z.array(z.string().max(40)).max(2).optional(),
  timeBucket: z
    .object({
      field: z.string().max(40),
      unit: z.enum(["week", "month", "quarter"]),
    })
    .optional(),
  orderBy: z
    .object({ by: z.enum(["value", "group"]), dir: z.enum(["asc", "desc"]) })
    .optional(),
  limit: z.number().int().min(1).max(100).default(50),
  chart: z.enum(["number", "table", "bar", "line"]),
});

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** The spec with semantic checks: fields exist in the view, operators and functions fit types. */
export const SpecSchema = BaseSpec.superRefine((spec, ctx) => {
  const fields = ALLOWED_FIELDS[spec.view];
  const def = (name: string | undefined) =>
    name !== undefined && Object.hasOwn(fields, name)
      ? fields[name]
      : undefined;
  const issue = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: "custom", message, path });

  const m = spec.metric;
  if (m.fn === "count") {
    if (m.field !== undefined && !def(m.field))
      issue(`Unknown field "${m.field}" in ${spec.view}`, ["metric", "field"]);
  } else {
    const d = def(m.field);
    if (!d) issue(`${m.fn} needs a field of ${spec.view}`, ["metric", "field"]);
    else if ((m.fn === "sum" || m.fn === "avg") && d.type !== "number")
      issue(`${m.fn} needs a number field, not ${d.type}`, ["metric", "field"]);
  }

  spec.filters.forEach((f, i) => {
    const d = def(f.field);
    if (!d)
      return issue(`Unknown field "${f.field}" in ${spec.view}`, [
        "filters",
        i,
        "field",
      ]);
    if (!OPS_FOR_TYPE[d.type].includes(f.op))
      return issue(`"${f.op}" does not work on a ${d.type} field`, [
        "filters",
        i,
        "op",
      ]);
    const list = Array.isArray(f.value);
    if ((f.op === "in" || f.op === "between") !== list)
      return issue(`"${f.op}" needs ${list ? "a single value" : "a list"}`, [
        "filters",
        i,
        "value",
      ]);
    if (f.op === "between" && (f.value as unknown[]).length !== 2)
      return issue("between needs two values", ["filters", i, "value"]);
    const values = (list ? f.value : [f.value]) as (string | number)[];
    if (
      d.type === "date" &&
      values.some((v) => typeof v !== "string" || !isoDate.test(v))
    )
      issue("Dates must look like YYYY-MM-DD", ["filters", i, "value"]);
    if (d.type === "number" && values.some((v) => !Number.isFinite(Number(v))))
      issue("Expected a number", ["filters", i, "value"]);
    if (d.type === "enum" && values.some((v) => !d.values?.includes(String(v))))
      issue(`Unknown value for ${d.label}`, ["filters", i, "value"]);
  });

  const groups = spec.groupBy ?? [];
  groups.forEach((g, i) => {
    if (!def(g)) issue(`Unknown field "${g}" in ${spec.view}`, ["groupBy", i]);
  });
  if (new Set(groups).size !== groups.length)
    issue("Group fields repeat", ["groupBy"]);

  if (spec.timeBucket) {
    const d = def(spec.timeBucket.field);
    if (!d || d.type !== "date")
      issue("timeBucket needs a date field", ["timeBucket", "field"]);
  }

  if (spec.chart === "line" && !spec.timeBucket)
    issue("A line chart needs a time bucket", ["chart"]);
  if (spec.chart === "number" && (groups.length || spec.timeBucket))
    issue("A single number cannot be grouped", ["chart"]);
});

export type ReportSpec = z.output<typeof SpecSchema>;
export type ReportSpecInput = z.input<typeof SpecSchema>;

export function fieldLabel(view: ReportView, field: string): string {
  return ALLOWED_FIELDS[view][field]?.label ?? field;
}
