/**
 * Deterministic keyword parser from a question to a spec. It is the mock LLM handler for
 * "reports.to_spec" (LLM_PROVIDER=mock, ADR-005) and the fallback when a real model's output fails
 * validation twice (AGENTS rule 11). It handles the presets and the few-shot examples. Pure.
 */
import {
  monthRange,
  quarterRange,
  weekRange,
  yearRange,
  type Range,
} from "./periods";
import { detectSensitive } from "./sensitive";
import type { ReportSpecInput } from "./spec";

export type ParseResult =
  { spec: ReportSpecInput } | { refuse: { reason: string } };

type Filter = NonNullable<ReportSpecInput["filters"]>[number];

const has = (q: string, ...words: RegExp[]) => words.some((w) => w.test(q));

function period(q: string, today: string): Range | null {
  if (/\blast month\b/.test(q)) return monthRange(today, -1);
  if (/\bthis month\b|\bmonth to date\b|\bis mahine\b/.test(q))
    return monthRange(today);
  if (/\bthis quarter\b|\bquarter to date\b/.test(q))
    return quarterRange(today);
  if (/\bthis week\b|\bis hafte\b/.test(q)) return weekRange(today);
  if (/\bthis year\b|\byear to date\b|\bis saal\b/.test(q))
    return yearRange(today);
  return null;
}

function bucket(q: string): "week" | "month" | "quarter" | null {
  if (
    /\b(each|per|by|every) month\b|\bmonthly\b|\bmonth by month\b|\bmonth-wise\b/.test(
      q,
    )
  )
    return "month";
  if (/\b(each|per|by|every) week\b|\bweekly\b/.test(q)) return "week";
  if (/\b(each|per|by|every) quarter\b|\bquarterly\b/.test(q)) return "quarter";
  return null;
}

function department(q: string): string | null {
  const m = q.match(
    /\b(?:in|at|for|of)\s+(?:the\s+)?(head office|store\s+(?:north|south|east|west))\b/,
  );
  if (!m) return null;
  return (m[1] as string).replace(/\b\w/g, (c) => c.toUpperCase());
}

const LEAVE_TYPES: [RegExp, string][] = [
  [/\bcasual\b|\bcl\b/, "CL"],
  [/\bsick\b|\bsl\b/, "SL"],
  [/\bearned\b|\bel\b|\bprivilege\b/, "EL"],
  [/\bloss of pay\b|\blop\b|\bunpaid\b/, "LOP"],
];

export function parseQuestion(question: string, today: string): ParseResult {
  const q = question
    .toLowerCase()
    .replace(/[?!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sensitive = detectSensitive(q);
  if (sensitive)
    return {
      refuse: {
        reason: `The question asks for ${sensitive.replace(/_/g, " ")} data.`,
      },
    };
  if (
    has(
      q,
      /\bemails?\b/,
      /\bnames?\b/,
      /\blist (all )?(the )?(employees|people|staff)\b/,
      /\bwho (is|are)\b/,
    )
  )
    return {
      refuse: {
        reason:
          "Reports give counts and totals, not individual people's details.",
      },
    };

  const range = period(q, today);
  const unit = bucket(q);
  const filters: Filter[] = [];
  const groupBy: string[] = [];
  const dept = department(q);

  const isAttendance = has(
    q,
    /\battendance\b/,
    /\babsen(t|ce|ces)\b/,
    /\bpresent\b/,
    /\bhalf[- ]day\b/,
  );
  const isLeave =
    !isAttendance &&
    has(
      q,
      /\bleaves?\b/,
      /\bchh?utti\b/,
      /\btime off\b/,
      /\bpending\b/,
      /\brequests?\b/,
      /\bapprovals?\b/,
    );
  const joiners = has(
    q,
    /\bjoin(ed|ers?|ing)?\b/,
    /\bhired?\b/,
    /\bnew hires?\b/,
  );
  const exits = has(
    q,
    /\bexit(s|ed)?\b/,
    /\bleft\b/,
    /\bresign(ed|ations?)?\b/,
    /\bleavers?\b/,
    /\battrition\b/,
  );

  if (
    /\b(by|per|each|across) (department|dept|store|team)s?\b|\bdepartment[- ]wise\b|\bstore[- ]wise\b/.test(
      q,
    )
  )
    groupBy.push("department");
  if (/\b(by|per|each|across) (location|city|site)s?\b/.test(q))
    groupBy.push("location");
  if (/\b(by|per|each) (designation|role|title)s?\b/.test(q))
    groupBy.push("designation");

  let spec: ReportSpecInput;
  if (isAttendance) {
    if (has(q, /\babsen(t|ce|ces)\b/))
      filters.push({ field: "status", op: "eq", value: "absent" });
    else if (has(q, /\bhalf[- ]day\b/))
      filters.push({ field: "status", op: "eq", value: "half_day" });
    else if (has(q, /\bpresent\b/))
      filters.push({ field: "status", op: "eq", value: "present" });
    else if (has(q, /\bby status\b/) || !groupBy.length) groupBy.push("status");
    if (range) filters.push({ field: "date", op: "between", value: range });
    if (dept) filters.push({ field: "department", op: "eq", value: dept });
    spec = {
      view: "attendance",
      metric: { fn: "count" },
      filters,
      groupBy: groupBy.filter((g) => g !== "location" && g !== "designation"),
      ...(unit ? { timeBucket: { field: "date", unit } } : {}),
      chart: "bar",
    };
  } else if (isLeave) {
    const type = LEAVE_TYPES.find(([re]) => re.test(q))?.[1];
    if (type) filters.push({ field: "leave_type_code", op: "eq", value: type });
    if (has(q, /\bpending\b/, /\bwaiting\b/, /\bopen\b/))
      filters.push({
        field: "status",
        op: "in",
        value: ["pending", "escalated"],
      });
    else if (has(q, /\brejected\b/))
      filters.push({ field: "status", op: "eq", value: "rejected" });
    else if (!has(q, /\bby status\b/) && !has(q, /\brequests?\b/))
      filters.push({
        field: "status",
        op: "in",
        value: ["approved", "auto_approved"],
      });
    if (range)
      filters.push({ field: "start_date", op: "between", value: range });
    if (dept) filters.push({ field: "department", op: "eq", value: dept });
    if (has(q, /\bby (leave )?type\b|\bper type\b|\btype[- ]wise\b/))
      groupBy.push("leave_type_code");
    if (has(q, /\bby status\b/)) groupBy.push("status");
    const days = has(q, /\bdays\b/);
    const people = has(
      q,
      /\bhow many (people|employees|staff)\b/,
      /\bwho('s| is)? on leave\b/,
      /\bon leave\b/,
    );
    spec = {
      view: "leave",
      metric: days
        ? { fn: "sum", field: "days" }
        : people
          ? { fn: "count_distinct", field: "employee_id" }
          : { fn: "count" },
      filters,
      groupBy: groupBy
        .filter((g) => g !== "location" && g !== "designation")
        .slice(0, 2),
      ...(unit ? { timeBucket: { field: "start_date", unit } } : {}),
      chart: "bar",
    };
  } else {
    const dateField = exits
      ? "date_of_exit"
      : joiners
        ? "date_of_joining"
        : null;
    if (dateField && range)
      filters.push({ field: dateField, op: "between", value: range });
    else if (exits)
      filters.push({ field: "status", op: "eq", value: "exited" });
    else if (!joiners)
      filters.push({ field: "status", op: "eq", value: "active" });
    if (dept) filters.push({ field: "department", op: "eq", value: dept });
    spec = {
      view: "employees",
      metric: { fn: "count" },
      filters,
      groupBy: groupBy.slice(0, 2),
      ...(unit
        ? { timeBucket: { field: dateField ?? "date_of_joining", unit } }
        : {}),
      chart: "bar",
    };
    if (
      !has(
        q,
        /\bheadcount\b/,
        /\bhow many\b/,
        /\bcount\b/,
        /\bnumber of\b/,
        /\bemployees?\b/,
        /\bstaff\b/,
        /\bpeople\b/,
        /\bteam\b/,
        /\bkitne\b/,
      ) &&
      !joiners &&
      !exits &&
      !groupBy.length
    )
      return {
        refuse: { reason: "The question is outside what the reports cover." },
      };
  }

  const grouped = (spec.groupBy?.length ?? 0) > 0;
  if (!grouped) delete spec.groupBy;
  spec.chart = spec.timeBucket
    ? has(q, /\btrend\b/, /\bover time\b/, /\bline\b/)
      ? "line"
      : "bar"
    : grouped
      ? has(q, /\btable\b/)
        ? "table"
        : "bar"
      : "number";
  return { spec };
}
