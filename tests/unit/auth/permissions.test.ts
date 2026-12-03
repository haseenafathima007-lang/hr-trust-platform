import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  allows,
  capabilities,
  FIELD_GROUPS,
  fieldGroup,
  MATRIX,
  whoCanSee,
  type Capability,
  type Cell,
  type Column,
} from "@/lib/auth/permissions";

/** Parses one matrix cell as written in docs/SECURITY_MODEL.md §3. */
function parseCell(text: string): Cell {
  let t = text.trim();
  if (t === "—") return { caps: [] };
  const caps: Capability[] = [];
  let scope: Cell["scope"];
  if (t.includes("(change via request)")) {
    caps.push("CR");
    t = t.replace("(change via request)", "");
  }
  for (const [marker, value] of [
    ["(own)", "own"],
    ["(all)", "all"],
  ] as const)
    if (t.includes(marker)) {
      scope = value;
      t = t.replace(marker, "");
    }
  if (t.includes("+ approve")) {
    caps.push("A");
    t = t.replace("+ approve", "");
  }
  for (const token of t.split(/\s+/).filter(Boolean)) {
    if (!["R", "M", "RV", "W"].includes(token))
      throw new Error(`Unknown token in matrix cell: ${text}`);
    caps.push(token as Capability);
  }
  return scope ? { caps, scope } : { caps };
}

const doc = readFileSync(join(process.cwd(), "docs/SECURITY_MODEL.md"), "utf8");
const section = doc.slice(
  doc.indexOf("## 3. Permission matrix"),
  doc.indexOf("## 4."),
);
const rows = section
  .split("\n")
  .filter((l) => l.startsWith("| ") && !l.startsWith("| Field group"))
  .filter((l) => !l.startsWith("| ---"))
  .map((l) =>
    l
      .split("|")
      .slice(1, -1)
      .map((x) => x.trim()),
  );
const COLUMNS: Column[] = ["self", "manager", "hr", "payroll"];
const sorted = (cell: Cell) => ({
  caps: [...cell.caps].sort(),
  scope: cell.scope,
});

describe("permission matrix mirrors SECURITY_MODEL §3", () => {
  test("same rows, in the same order", () => {
    expect(rows.map((r) => r[0])).toEqual(
      FIELD_GROUPS.map((g) => MATRIX[g].label),
    );
  });
  const cells = FIELD_GROUPS.flatMap((group, i) =>
    COLUMNS.map((column, j) => [group, column, rows[i]?.[j + 1]] as const),
  );
  test.each(cells)("%s × %s matches the doc (%s)", (group, column, text) => {
    expect(text).toBeDefined();
    expect(sorted(MATRIX[group].cells[column])).toEqual(
      sorted(parseCell(text as string)),
    );
  });
});

describe("effective capabilities", () => {
  test("employee: self only", () => {
    expect(allows("employee", "self", "email", "write")).toBe(true);
    expect(allows("employee", "self", "date_of_birth", "write")).toBe(false);
    expect(allows("employee", "self", "pan", "view")).toBe(true); // masked
    expect(allows("employee", "self", "pan", "reveal")).toBe(false);
    expect(allows("employee", "self", "bank_account", "request")).toBe(true);
    expect(allows("employee", "self", "gross", "view")).toBe(false);
    expect(allows("employee", "self", "access_log", "view")).toBe(true);
    expect(allows("employee", "other", "profile", "view")).toBe(false);
    expect(allows("employee", "all", "payroll_export", "export")).toBe(false);
  });
  test("manager: reports only, never identifiers or salary", () => {
    expect(allows("manager", "report", "profile", "view")).toBe(true);
    expect(allows("manager", "report", "phone", "view")).toBe(true);
    expect(allows("manager", "report", "leave", "approve")).toBe(true);
    expect(allows("manager", "report", "address", "view")).toBe(false);
    expect(allows("manager", "report", "gross", "reveal")).toBe(false);
    expect(allows("manager", "report", "pan", "view")).toBe(false);
    // "R (own)": a manager reads their own access log, not a report's.
    expect(allows("manager", "report", "access_log", "view")).toBe(false);
    expect(allows("manager", "self", "access_log", "view")).toBe(true);
    expect(allows("manager", "other", "profile", "view")).toBe(false);
    expect(allows("manager", "all", "profile", "view")).toBe(false);
  });
  test("hr and admin: everything, including bulk", () => {
    for (const role of ["hr", "admin"] as const) {
      expect(allows(role, "other", "gross", "reveal")).toBe(true);
      expect(allows(role, "other", "access_log", "view")).toBe(true);
      expect(allows(role, "all", "payroll_export", "export")).toBe(true);
      expect(allows(role, "all", "review_items", "view")).toBe(true);
      expect(allows(role, "other", "date_of_birth", "write")).toBe(true);
    }
  });
  test("payroll: masked identifiers and salary with reveal, no private fields, own log only", () => {
    expect(allows("payroll", "other", "bank_account", "reveal")).toBe(true);
    expect(allows("payroll", "all", "payroll_export", "export")).toBe(true);
    expect(allows("payroll", "other", "address", "view")).toBe(false);
    expect(allows("payroll", "all", "import_rows", "view")).toBe(false);
    expect(allows("payroll", "other", "access_log", "view")).toBe(false);
    expect(allows("payroll", "self", "access_log", "view")).toBe(true);
    expect(allows("payroll", "other", "pan", "write")).toBe(false);
  });
  test("self rights add to the role column on your own record", () => {
    expect([...capabilities("hr", "self", "personal")].sort()).toEqual([
      "R",
      "W",
    ]);
    expect([...capabilities("payroll", "self", "identity")].sort()).toEqual([
      "CR",
      "M",
      "RV",
    ]);
  });
  test("unknown fields are a programming error", () => {
    expect(() => fieldGroup("shoe_size")).toThrow();
  });
  test("privacy notice lines come from the matrix", () => {
    expect(whoCanSee("salary")).toEqual([
      "HR and admins can see the last 4 characters and can reveal with a logged reason",
      "Payroll can see the last 4 characters and can reveal with a logged reason",
    ]);
    expect(whoCanSee("personal")).toEqual([
      "You can see",
      "HR and admins can see",
    ]);
  });
});
