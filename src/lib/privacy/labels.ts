/** Human labels for access_log field names (Who viewed my data). Pure. */
import { FIELD_LABELS } from "@/lib/ingest/labels";

const SPECIAL: Record<string, string> = {
  "*masked*": "Masked PAN, Aadhaar and bank account",
  profile: "Profile (contact details)",
  private_details: "Date of birth, address and emergency contact",
  gross: "Salary",
  basic: "Salary (basic)",
  "bank_account,pan,gross": "Bank account, PAN and salary (payroll export)",
  payroll_export: "Payroll inputs export",
  access_log: "Access log",
  import_rows: "Import rows",
  review_items: "Review queue",
  change_requests: "Change requests",
  offboarding: "Offboarding",
  leave: "Leave requests",
  attendance: "Attendance",
};

export function accessFieldLabel(field: string | null): string {
  if (!field) return "Record";
  if (field in SPECIAL) return SPECIAL[field] as string;
  if (field in FIELD_LABELS)
    return FIELD_LABELS[field as keyof typeof FIELD_LABELS];
  // Comma-separated lists (bulk reads) read as "A, B and C".
  if (field.includes(",")) {
    const parts = field.split(",").map((f) => accessFieldLabel(f.trim()));
    return parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
      : (parts[0] as string);
  }
  return field.replace(/_/g, " ");
}

export const ROLE_LABELS: Record<string, string> = {
  employee: "Employee",
  manager: "Manager",
  hr: "HR",
  admin: "Admin",
  payroll: "Payroll",
};
