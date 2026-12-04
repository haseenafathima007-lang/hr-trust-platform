import type { Role } from "./session";
const all: Role[] = ["employee", "manager", "hr", "admin", "payroll"];
const staff: Role[] = ["hr", "admin"];
/** Sections that have real pages; the rest link to the coming-soon placeholder. */
export const implemented = new Set([
  "home",
  "employees",
  "imports",
  "review",
  "leave",
  "payroll",
  "reports",
  "privacy",
  "admin",
]);
export const navHref = (slug: string) =>
  implemented.has(slug) ? `/${slug}` : `/coming-soon?section=${slug}`;
export const navigation: { label: string; slug: string; roles: Role[] }[] = [
  { label: "Home", slug: "home", roles: all },
  {
    label: "Employees",
    slug: "employees",
    roles: ["manager", "payroll", ...staff],
  },
  { label: "Imports", slug: "imports", roles: staff },
  { label: "Review", slug: "review", roles: staff },
  { label: "Leave", slug: "leave", roles: all },
  { label: "Payroll inputs", slug: "payroll", roles: ["payroll", ...staff] },
  { label: "Reports", slug: "reports", roles: all },
  { label: "Privacy", slug: "privacy", roles: all },
  { label: "Admin", slug: "admin", roles: ["admin"] },
];
