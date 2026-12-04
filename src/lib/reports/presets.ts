/**
 * RPT-5: 6 to 10 preset questions per role, as specs (no AI). Dates are filled in from today's IST
 * date. Rows still pass through RLS, so "my team" and "my" presets need no person filters beyond
 * leaving the caller out of team counts. Pure.
 */
import type { Role } from "@/lib/auth/permissions";
import { monthRange, quarterRange, weekRange, yearRange } from "./periods";
import type { ReportSpecInput } from "./spec";

export interface Preset {
  id: string;
  label: string;
  spec: ReportSpecInput;
}

const TAKEN = ["approved", "auto_approved"];
const WAITING = ["pending", "escalated"];

export function presetsFor(
  role: Role,
  today: string,
  employeeId: string,
): Preset[] {
  const month = monthRange(today);
  const quarter = quarterRange(today);
  const year = yearRange(today);
  const week = weekRange(today);

  const headcountByDepartment: Preset = {
    id: "headcount-by-department",
    label: "Headcount by department",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "status", op: "eq", value: "active" }],
      groupBy: ["department"],
      chart: "bar",
    },
  };
  const headcountByLocation: Preset = {
    id: "headcount-by-location",
    label: "Headcount by location",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "status", op: "eq", value: "active" }],
      groupBy: ["location"],
      chart: "bar",
    },
  };
  const joinersPerMonth: Preset = {
    id: "joiners-per-month",
    label: "Joiners per month this year",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "date_of_joining", op: "between", value: year }],
      timeBucket: { field: "date_of_joining", unit: "month" },
      chart: "bar",
    },
  };
  const joinersThisMonth: Preset = {
    id: "joiners-this-month",
    label: "Joiners this month",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "date_of_joining", op: "between", value: month }],
      chart: "number",
    },
  };
  const exitsThisQuarter: Preset = {
    id: "exits-this-quarter",
    label: "Exits this quarter",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "date_of_exit", op: "between", value: quarter }],
      chart: "number",
    },
  };
  const exitsThisMonth: Preset = {
    id: "exits-this-month",
    label: "Exits this month",
    spec: {
      view: "employees",
      metric: { fn: "count" },
      filters: [{ field: "date_of_exit", op: "between", value: month }],
      chart: "number",
    },
  };
  const leaveDaysByType: Preset = {
    id: "leave-days-by-type-month",
    label: "Leave days taken by type this month",
    spec: {
      view: "leave",
      metric: { fn: "sum", field: "days" },
      filters: [
        { field: "status", op: "in", value: TAKEN },
        { field: "start_date", op: "between", value: month },
      ],
      groupBy: ["leave_type_code"],
      chart: "bar",
    },
  };
  const pendingByDepartment: Preset = {
    id: "pending-by-department",
    label: "Pending leave requests by department",
    spec: {
      view: "leave",
      metric: { fn: "count" },
      filters: [{ field: "status", op: "in", value: WAITING }],
      groupBy: ["department"],
      chart: "bar",
    },
  };
  // A rate is not a spec metric; absences counted per store are the closest honest answer.
  const absencesByStore: Preset = {
    id: "absences-by-store-month",
    label: "Absences by store this month",
    spec: {
      view: "attendance",
      metric: { fn: "count" },
      filters: [
        { field: "status", op: "eq", value: "absent" },
        { field: "date", op: "between", value: month },
      ],
      groupBy: ["department"],
      chart: "bar",
    },
  };
  const requestsByStatusQuarter: Preset = {
    id: "requests-by-status-quarter",
    label: "Leave requests by status this quarter",
    spec: {
      view: "leave",
      metric: { fn: "count" },
      filters: [{ field: "created_at", op: "between", value: quarter }],
      groupBy: ["status"],
      chart: "bar",
    },
  };
  const lopByDepartment: Preset = {
    id: "lop-by-department-month",
    label: "Loss-of-pay days by department this month",
    spec: {
      view: "leave",
      metric: { fn: "sum", field: "days" },
      filters: [
        { field: "leave_type_code", op: "eq", value: "LOP" },
        { field: "status", op: "in", value: TAKEN },
        { field: "start_date", op: "between", value: month },
      ],
      groupBy: ["department"],
      chart: "bar",
    },
  };

  switch (role) {
    case "hr":
    case "admin":
      return [
        headcountByDepartment,
        joinersPerMonth,
        exitsThisQuarter,
        leaveDaysByType,
        pendingByDepartment,
        absencesByStore,
        headcountByLocation,
        requestsByStatusQuarter,
      ];
    case "payroll":
      return [
        headcountByLocation,
        joinersThisMonth,
        exitsThisMonth,
        leaveDaysByType,
        lopByDepartment,
        absencesByStore,
      ];
    case "manager": {
      const notMe = {
        field: "employee_id",
        op: "neq",
        value: employeeId,
      } as const;
      return [
        {
          id: "team-on-leave-week",
          label: "My team on leave this week",
          spec: {
            view: "leave",
            metric: { fn: "count_distinct", field: "employee_id" },
            filters: [
              notMe,
              { field: "status", op: "in", value: TAKEN },
              { field: "start_date", op: "lte", value: week[1] },
              { field: "end_date", op: "gte", value: week[0] },
            ],
            chart: "number",
          },
        },
        {
          id: "team-leave-quarter",
          label: "Leave taken by my team this quarter",
          spec: {
            view: "leave",
            metric: { fn: "sum", field: "days" },
            filters: [
              notMe,
              { field: "status", op: "in", value: TAKEN },
              { field: "start_date", op: "between", value: quarter },
            ],
            groupBy: ["leave_type_code"],
            chart: "bar",
          },
        },
        {
          id: "team-pending",
          label: "Pending requests in my team",
          spec: {
            view: "leave",
            metric: { fn: "count" },
            filters: [notMe, { field: "status", op: "in", value: WAITING }],
            chart: "number",
          },
        },
        {
          id: "team-by-designation",
          label: "My team by designation",
          spec: {
            view: "employees",
            metric: { fn: "count" },
            filters: [
              { field: "id", op: "neq", value: employeeId },
              { field: "status", op: "eq", value: "active" },
            ],
            groupBy: ["designation"],
            chart: "bar",
          },
        },
        {
          id: "team-absences-month",
          label: "Team absences this month",
          spec: {
            view: "attendance",
            metric: { fn: "count" },
            filters: [
              notMe,
              { field: "status", op: "eq", value: "absent" },
              { field: "date", op: "between", value: month },
            ],
            chart: "number",
          },
        },
        {
          id: "team-leave-by-month",
          label: "Team leave days by month this year",
          spec: {
            view: "leave",
            metric: { fn: "sum", field: "days" },
            filters: [
              notMe,
              { field: "status", op: "in", value: TAKEN },
              { field: "start_date", op: "between", value: year },
            ],
            timeBucket: { field: "start_date", unit: "month" },
            chart: "line",
          },
        },
      ];
    }
    case "employee":
      return [
        {
          id: "my-leave-by-type-year",
          label: "My leave taken this year by type",
          spec: {
            view: "leave",
            metric: { fn: "sum", field: "days" },
            filters: [
              { field: "status", op: "in", value: TAKEN },
              { field: "start_date", op: "between", value: year },
            ],
            groupBy: ["leave_type_code"],
            chart: "bar",
          },
        },
        {
          id: "my-requests-by-status",
          label: "My leave requests by status",
          spec: {
            view: "leave",
            metric: { fn: "count" },
            groupBy: ["status"],
            chart: "bar",
          },
        },
        {
          id: "my-pending",
          label: "My pending leave requests",
          spec: {
            view: "leave",
            metric: { fn: "count" },
            filters: [{ field: "status", op: "in", value: WAITING }],
            chart: "number",
          },
        },
        {
          id: "my-attendance-month",
          label: "My attendance this month",
          spec: {
            view: "attendance",
            metric: { fn: "count" },
            filters: [{ field: "date", op: "between", value: month }],
            groupBy: ["status"],
            chart: "bar",
          },
        },
        {
          id: "my-absences-year",
          label: "My absences by month this year",
          spec: {
            view: "attendance",
            metric: { fn: "count" },
            filters: [
              { field: "status", op: "eq", value: "absent" },
              { field: "date", op: "between", value: year },
            ],
            timeBucket: { field: "date", unit: "month" },
            chart: "bar",
          },
        },
        {
          id: "my-leave-days-by-month",
          label: "My leave days by month this year",
          spec: {
            view: "leave",
            metric: { fn: "sum", field: "days" },
            filters: [
              { field: "status", op: "in", value: TAKEN },
              { field: "start_date", op: "between", value: year },
            ],
            timeBucket: { field: "start_date", unit: "month" },
            chart: "line",
          },
        },
      ];
  }
}
