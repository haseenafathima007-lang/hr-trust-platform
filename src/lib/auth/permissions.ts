/**
 * The permission matrix from docs/SECURITY_MODEL.md §3, encoded once as data. RLS in the database
 * is the enforcement; this mirror gives route handlers clear errors and lets them log denied
 * attempts (src/lib/auth/guard.ts). tests/unit/auth/permissions.test.ts checks every cell against
 * the table in the doc. Pure module: safe for client and server code.
 */
import type { Database } from "@/lib/db/types";

export type Role = Database["public"]["Enums"]["app_role"];

/** R read, M masked read, RV reveal with reason, W write, CR change via request, A approve. */
export type Capability = "R" | "M" | "RV" | "W" | "CR" | "A";
/** Matrix columns. `hr` is the "hr / admin" column. */
export type Column = "self" | "manager" | "hr" | "payroll";
/** `own`: the cell applies to the viewer's own record only. `all`: every record in the org. */
export interface Cell {
  caps: readonly Capability[];
  scope?: "own" | "all";
}

export const FIELD_GROUPS = [
  "work",
  "contact",
  "birth",
  "personal",
  "identity",
  "bank",
  "ifsc",
  "salary",
  "leave",
  "attendance",
  "access_log",
] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

const c = (caps: Capability[], scope?: Cell["scope"]): Cell =>
  scope ? { caps, scope } : { caps };
const none = c([]);

export const MATRIX: Record<
  FieldGroup,
  { label: string; cells: Record<Column, Cell> }
> = {
  work: {
    label: "Name, department, designation, location, manager",
    cells: {
      self: c(["R"]),
      manager: c(["R"]),
      hr: c(["R", "W"]),
      payroll: c(["R"]),
    },
  },
  contact: {
    label: "Email, phone",
    cells: {
      self: c(["R", "W"]),
      manager: c(["R"]),
      hr: c(["R", "W"]),
      payroll: c(["R"]),
    },
  },
  birth: {
    label: "Date of birth, gender",
    cells: { self: c(["R"]), manager: none, hr: c(["R", "W"]), payroll: none },
  },
  personal: {
    label: "Address, emergency contact",
    cells: {
      self: c(["R", "W"]),
      manager: none,
      hr: c(["R", "W"]),
      payroll: none,
    },
  },
  identity: {
    label: "PAN, Aadhaar",
    cells: {
      self: c(["M", "CR"]),
      manager: none,
      hr: c(["M", "RV", "W"]),
      payroll: c(["M", "RV"]),
    },
  },
  bank: {
    label: "Bank account",
    cells: {
      self: c(["M", "CR"]),
      manager: none,
      hr: c(["M", "RV", "W"]),
      payroll: c(["M", "RV"]),
    },
  },
  ifsc: {
    label: "IFSC",
    cells: {
      self: c(["R", "CR"]),
      manager: none,
      hr: c(["R", "W"]),
      payroll: c(["R"]),
    },
  },
  salary: {
    label: "Salary",
    cells: {
      self: none,
      manager: none,
      hr: c(["M", "RV", "W"]),
      payroll: c(["M", "RV"]),
    },
  },
  leave: {
    label: "Leave requests",
    cells: {
      self: c(["R", "W"], "own"),
      manager: c(["R", "A"]),
      hr: c(["R", "W"]),
      payroll: c(["R"]),
    },
  },
  attendance: {
    label: "Attendance",
    cells: {
      self: c(["R"]),
      manager: c(["R"]),
      hr: c(["R", "W"]),
      payroll: c(["R"]),
    },
  },
  access_log: {
    label: "Own access log",
    cells: {
      self: c(["R"]),
      manager: c(["R"], "own"),
      hr: c(["R"], "all"),
      payroll: c(["R"], "own"),
    },
  },
};

/**
 * Field names used by routes and access_log rows, mapped to their matrix row. `profile` is the
 * employee record as a whole (its work fields); the rest are column or log field names.
 */
export const FIELD_GROUP: Record<string, FieldGroup> = {
  profile: "work",
  employee_code: "work",
  full_name: "work",
  department: "work",
  designation: "work",
  location: "work",
  manager: "work",
  date_of_joining: "work",
  date_of_exit: "work",
  offboarding: "work",
  email: "contact",
  phone: "contact",
  date_of_birth: "birth",
  gender: "birth",
  address: "personal",
  emergency_contact_name: "personal",
  emergency_contact_phone: "personal",
  import_rows: "personal",
  review_items: "personal",
  pan: "identity",
  change_requests: "identity",
  aadhaar: "identity",
  bank_account: "bank",
  ifsc: "ifsc",
  gross: "salary",
  basic: "salary",
  payroll_export: "salary",
  leave: "leave",
  attendance: "attendance",
  access_log: "access_log",
};

export function fieldGroup(field: string): FieldGroup {
  const group = FIELD_GROUP[field];
  if (!group)
    throw new Error(`Unknown field for the permission matrix: ${field}`);
  return group;
}

/** How the subject relates to the viewer. `all` is an org-wide (bulk) action with no single subject. */
export type Relation = "self" | "report" | "other" | "all";

const ROLE_COLUMN: Record<Role, Column | null> = {
  employee: null,
  manager: "manager",
  hr: "hr",
  admin: "hr",
  payroll: "payroll",
};

/**
 * Capabilities a role has on one field group of a subject. Self rights come from the self column;
 * a role column applies to the viewer's own record too, to other people only when its scope is not
 * `own`, and the manager column only to direct reports.
 */
export function capabilities(
  role: Role,
  relation: Relation,
  group: FieldGroup,
): Set<Capability> {
  const row = MATRIX[group].cells;
  const caps = new Set<Capability>();
  if (relation === "self") row.self.caps.forEach((x) => caps.add(x));
  const column = ROLE_COLUMN[role];
  if (!column) return caps;
  const cell = row[column];
  const applies =
    relation === "self" ||
    (cell.scope !== "own" &&
      (column === "manager" ? relation === "report" : true));
  if (applies) cell.caps.forEach((x) => caps.add(x));
  return caps;
}

export type Need =
  "view" | "reveal" | "export" | "write" | "request" | "approve";

/** Capabilities that satisfy each need (any one of them). Export needs reveal rights. */
export const NEED_CAPS: Record<Need, readonly Capability[]> = {
  view: ["R", "M"],
  reveal: ["RV"],
  export: ["RV"],
  write: ["W"],
  request: ["CR"],
  approve: ["A"],
};

export function allows(
  role: Role,
  relation: Relation,
  field: string,
  need: Need,
): boolean {
  const caps = capabilities(role, relation, fieldGroup(field));
  return NEED_CAPS[need].some((x) => caps.has(x));
}

const COLUMN_LABELS: Record<Column, string> = {
  self: "You",
  manager: "Your manager",
  hr: "HR and admins",
  payroll: "Payroll",
};
const CAP_WORDS: Partial<Record<Capability, string>> = {
  R: "can see",
  M: "can see the last 4 characters",
  RV: "can reveal with a logged reason",
};

/** "Who can see it" lines for the privacy notice, derived from the matrix. */
export function whoCanSee(group: FieldGroup): string[] {
  const row = MATRIX[group].cells;
  return (Object.keys(COLUMN_LABELS) as Column[]).flatMap((col) => {
    const cell = row[col];
    if (col !== "self" && cell.scope === "own") return [];
    const words = cell.caps
      .map((x) => CAP_WORDS[x])
      .filter((x): x is string => !!x);
    if (!words.length) return [];
    // "can see" plus a masked view reads as "can see"; reveal adds to the masked view.
    const text = words.includes("can see") ? ["can see"] : words;
    return [`${COLUMN_LABELS[col]} ${text.join(" and ")}`];
  });
}
