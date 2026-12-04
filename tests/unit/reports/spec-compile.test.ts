import { describe as group, expect, test } from "vitest";
import { compile, describe } from "@/lib/reports/compile";
import { SpecSchema, type ReportSpecInput } from "@/lib/reports/spec";

const base = {
  view: "employees",
  metric: { fn: "count" },
  chart: "number",
} as const;

group("spec validation", () => {
  test("valid specs parse with defaults", () => {
    const s = SpecSchema.parse(base);
    expect(s).toMatchObject({ filters: [], limit: 50 });
  });
  test.each<[string, ReportSpecInput, string]>([
    ["unknown view", { ...base, view: "salaries" as never }, "view"],
    [
      "unknown field",
      { ...base, chart: "bar", groupBy: ["salary"] },
      'Unknown field "salary"',
    ],
    [
      "field from another view",
      { ...base, chart: "bar", groupBy: ["leave_type_code"] },
      "Unknown field",
    ],
    [
      "sum on text",
      { ...base, metric: { fn: "sum", field: "department" } },
      "sum needs a number field",
    ],
    [
      "avg without field",
      { ...base, metric: { fn: "avg" } },
      "avg needs a field",
    ],
    [
      "timeBucket on text",
      {
        ...base,
        chart: "bar",
        timeBucket: { field: "department", unit: "month" },
      },
      "timeBucket needs a date field",
    ],
    [
      "contains on a date",
      {
        ...base,
        filters: [{ field: "date_of_joining", op: "contains", value: "2026" }],
      },
      "does not work on a date field",
    ],
    [
      "gte on text",
      { ...base, filters: [{ field: "location", op: "gte", value: "M" }] },
      "does not work on a text field",
    ],
    [
      "between with one value",
      {
        ...base,
        filters: [
          { field: "date_of_joining", op: "between", value: "2026-01-01" },
        ],
      },
      "needs a list",
    ],
    [
      "bad date",
      {
        ...base,
        filters: [{ field: "date_of_joining", op: "gte", value: "last year" }],
      },
      "YYYY-MM-DD",
    ],
    [
      "unknown enum value",
      { ...base, filters: [{ field: "status", op: "eq", value: "fired" }] },
      "Unknown value for Status",
    ],
    [
      "seven filters",
      {
        ...base,
        filters: Array(7).fill({ field: "status", op: "eq", value: "active" }),
      },
      "filters",
    ],
    [
      "three groups",
      {
        ...base,
        chart: "bar",
        groupBy: ["department", "location", "designation"],
      },
      "groupBy",
    ],
    ["limit 101", { ...base, limit: 101 }, "limit"],
    [
      "line without bucket",
      { ...base, chart: "line", groupBy: ["department"] },
      "line chart needs a time bucket",
    ],
    [
      "grouped number",
      { ...base, groupBy: ["department"] },
      "single number cannot be grouped",
    ],
    [
      "prototype key",
      { ...base, chart: "bar", groupBy: ["constructor"] },
      "Unknown field",
    ],
  ])("rejects %s", (_name, spec, message) => {
    const r = SpecSchema.safeParse(spec);
    expect(r.success).toBe(false);
    const text = (r.error?.issues ?? [])
      .map((i) => `${i.path.join(".")} ${i.message}`)
      .join(" | ");
    expect(text).toContain(message);
  });
});

const INJECTION = "'; drop table employees; --";

/** 15 representative specs and their exact compiled run_report argument. */
const CASES: [string, ReportSpecInput, Record<string, unknown>][] = [
  [
    "total headcount",
    { ...base, filters: [{ field: "status", op: "eq", value: "active" }] },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "status", op: "eq", value: "active" }],
      limit: 50,
    },
  ],
  [
    "headcount by department",
    { ...base, chart: "bar", groupBy: ["department"] },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [],
      limit: 50,
      groupBy: ["department"],
    },
  ],
  [
    "two groups",
    { ...base, chart: "table", groupBy: ["department", "location"] },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [],
      limit: 50,
      groupBy: ["department", "location"],
    },
  ],
  [
    "joiners per month",
    {
      ...base,
      chart: "bar",
      filters: [
        {
          field: "date_of_joining",
          op: "between",
          value: ["2026-01-01", "2026-12-31"],
        },
      ],
      timeBucket: { field: "date_of_joining", unit: "month" },
    },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [
        {
          field: "date_of_joining",
          op: "between",
          value: ["2026-01-01", "2026-12-31"],
        },
      ],
      limit: 50,
      timeBucket: { field: "date_of_joining", unit: "month" },
    },
  ],
  [
    "exits per quarter, line",
    {
      ...base,
      chart: "line",
      timeBucket: { field: "date_of_exit", unit: "quarter" },
    },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [],
      limit: 50,
      timeBucket: { field: "date_of_exit", unit: "quarter" },
    },
  ],
  [
    "distinct locations",
    { ...base, metric: { fn: "count_distinct", field: "location" } },
    {
      view: "employees",
      metric: { fn: "count_distinct", field: "location" },
      filters: [],
      limit: 50,
    },
  ],
  [
    "sum of leave days by type",
    {
      view: "leave",
      metric: { fn: "sum", field: "days" },
      chart: "bar",
      groupBy: ["leave_type_code"],
      filters: [
        { field: "status", op: "in", value: ["approved", "auto_approved"] },
      ],
    },
    {
      view: "leave",
      metric: { fn: "sum", field: "days" },
      filters: [
        { field: "status", op: "in", value: ["approved", "auto_approved"] },
      ],
      limit: 50,
      groupBy: ["leave_type_code"],
    },
  ],
  [
    "average leave length",
    { view: "leave", metric: { fn: "avg", field: "days" }, chart: "number" },
    {
      view: "leave",
      metric: { fn: "avg", field: "days" },
      filters: [],
      limit: 50,
    },
  ],
  [
    "leave at least 3 days",
    {
      view: "leave",
      metric: { fn: "count" },
      chart: "number",
      filters: [{ field: "days", op: "gte", value: 3 }],
    },
    {
      view: "leave",
      metric: { fn: "count" },
      filters: [{ field: "days", op: "gte", value: 3 }],
      limit: 50,
    },
  ],
  [
    "weekly leave trend",
    {
      view: "leave",
      metric: { fn: "count" },
      chart: "line",
      timeBucket: { field: "start_date", unit: "week" },
      orderBy: { by: "group", dir: "asc" },
    },
    {
      view: "leave",
      metric: { fn: "count" },
      filters: [],
      limit: 50,
      timeBucket: { field: "start_date", unit: "week" },
      orderBy: { by: "group", dir: "asc" },
    },
  ],
  [
    "top 5 departments by requests",
    {
      view: "leave",
      metric: { fn: "count" },
      chart: "bar",
      groupBy: ["department"],
      orderBy: { by: "value", dir: "desc" },
      limit: 5,
    },
    {
      view: "leave",
      metric: { fn: "count" },
      filters: [],
      limit: 5,
      groupBy: ["department"],
      orderBy: { by: "value", dir: "desc" },
    },
  ],
  [
    "absences this month",
    {
      view: "attendance",
      metric: { fn: "count" },
      chart: "number",
      filters: [
        { field: "status", op: "eq", value: "absent" },
        { field: "date", op: "between", value: ["2026-12-01", "2026-12-31"] },
      ],
    },
    {
      view: "attendance",
      metric: { fn: "count" },
      filters: [
        { field: "status", op: "eq", value: "absent" },
        { field: "date", op: "between", value: ["2026-12-01", "2026-12-31"] },
      ],
      limit: 50,
    },
  ],
  [
    "attendance by status and department",
    {
      view: "attendance",
      metric: { fn: "count" },
      chart: "table",
      groupBy: ["status", "department"],
    },
    {
      view: "attendance",
      metric: { fn: "count" },
      filters: [],
      limit: 50,
      groupBy: ["status", "department"],
    },
  ],
  [
    "department contains",
    {
      ...base,
      chart: "bar",
      groupBy: ["location"],
      filters: [{ field: "department", op: "contains", value: "Store" }],
    },
    {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "department", op: "contains", value: "Store" }],
      limit: 50,
      groupBy: ["location"],
    },
  ],
  [
    "count with a stray field is just a count",
    { ...base, metric: { fn: "count", field: "department" } },
    { view: "employees", metric: { fn: "count" }, filters: [], limit: 50 },
  ],
];

group("compiler", () => {
  test.each(CASES)("%s", (_name, spec, expected) => {
    expect(compile(spec)).toEqual({ fn: "run_report", args: { p: expected } });
  });

  test.each<[string, NonNullable<ReportSpecInput["filters"]>[number]]>([
    ["eq", { field: "department", op: "eq", value: INJECTION }],
    ["neq", { field: "location", op: "neq", value: INJECTION }],
    [
      "contains",
      { field: "designation", op: "contains", value: `x%_\\${INJECTION}` },
    ],
    [
      "in",
      {
        field: "location",
        op: "in",
        value: [INJECTION, "Robert'); DROP TABLE Students;--"],
      },
    ],
  ])(
    "injection text in a %s value stays a plain value",
    (_op, filter) => {
      const { args } = compile({ ...base, filters: [filter] });
      // Values are carried untouched inside the parameter; identifiers come only from the allow-list.
      expect(args.p.filters).toEqual([filter]);
      expect(Object.keys(args.p)).toEqual([
        "view",
        "metric",
        "filters",
        "limit",
      ]);
    },
  );

  test("injection in identifiers or operators is rejected before compiling", () => {
    for (const spec of [
      { ...base, chart: "bar", groupBy: [`department; ${INJECTION}`] },
      {
        ...base,
        filters: [{ field: `status) or (1=1`, op: "eq", value: "active" }],
      },
      {
        ...base,
        filters: [{ field: "status", op: "eq; drop", value: "active" }],
      },
      {
        ...base,
        metric: {
          fn: "count_distinct",
          field: 'id"; drop table employees; --',
        },
      },
      {
        ...base,
        chart: "bar",
        timeBucket: { field: "date_of_joining", unit: "month'); drop" },
      },
    ])
      expect(() => compile(spec as never)).toThrow();
  });
});

group("plain-words description", () => {
  test("says what was counted, grouped and filtered", () => {
    expect(
      describe(
        SpecSchema.parse({
          ...base,
          chart: "bar",
          groupBy: ["department"],
          filters: [{ field: "status", op: "eq", value: "active" }],
        }),
      ),
    ).toBe(
      "Showing: count of employees, grouped by department, status is active",
    );
    expect(
      describe(
        SpecSchema.parse({
          view: "leave",
          metric: { fn: "sum", field: "days" },
          chart: "line",
          timeBucket: { field: "start_date", unit: "month" },
          filters: [
            { field: "status", op: "in", value: ["approved", "auto_approved"] },
            {
              field: "start_date",
              op: "between",
              value: ["2026-01-01", "2026-12-31"],
            },
          ],
        }),
      ),
    ).toBe(
      "Showing: total days of leave requests, per month of start date, status is one of approved, auto approved, start date between 2026-01-01 and 2026-12-31",
    );
    expect(
      describe(
        SpecSchema.parse({
          view: "leave",
          metric: { fn: "count" },
          chart: "number",
          filters: [{ field: "days", op: "gte", value: 3 }],
        }),
      ),
    ).toBe("Showing: count of leave requests, days at least 3");
  });
});
