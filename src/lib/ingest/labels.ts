import type { CanonicalField } from "./canonical";

/** Human labels for canonical fields (UI only). */
export const FIELD_LABELS: Record<CanonicalField, string> = {
  employee_code: "Employee code",
  full_name: "Full name",
  email: "Email",
  phone: "Phone",
  date_of_birth: "Date of birth",
  gender: "Gender",
  department: "Department",
  designation: "Designation",
  location: "Location",
  manager_email: "Manager email",
  date_of_joining: "Date of joining",
  date_of_exit: "Date of exit",
  address: "Address",
  emergency_contact_name: "Emergency contact name",
  emergency_contact_phone: "Emergency contact phone",
  pan: "PAN",
  aadhaar: "Aadhaar",
  bank_account: "Bank account",
  ifsc: "IFSC",
  monthly_gross: "Monthly gross (payroll input)",
};

export const BATCH_STATUS_LABELS: Record<string, string> = {
  uploaded: "Uploading",
  mapping: "Needs mapping",
  processing: "Processing",
  review: "Needs review",
  completed: "Completed",
  failed: "Failed",
};

export const MERGE_ACTION_LABELS: Record<string, string> = {
  create: "Created from import",
  auto_link: "Auto-linked import row",
  link: "Linked by HR from review",
  undo: "Merge undone",
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  return s < 60
    ? `${s.toFixed(1)} s`
    : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
