/**
 * Data categories, why we hold them, and which retention period applies (DPDP Act 2023: notice
 * and purpose). Shown on /privacy with "who can see it" from the permission matrix. Design
 * support, not legal advice.
 */
import type { FieldGroup } from "@/lib/auth/permissions";

export type RetentionKind = "personal" | "payroll" | "work";

export interface DataCategory {
  group: FieldGroup;
  label: string;
  examples: string;
  purpose: string;
  retention: RetentionKind;
}

export const DATA_CATEGORIES: readonly DataCategory[] = [
  {
    group: "work",
    label: "Work details",
    examples: "Name, employee code, department, designation, location, manager",
    purpose:
      "Running your employment: approvals, reporting lines and payroll inputs.",
    retention: "work",
  },
  {
    group: "contact",
    label: "Contact details",
    examples: "Work email, phone",
    purpose:
      "Sending you approvals, leave updates and requests to check your record.",
    retention: "personal",
  },
  {
    group: "birth",
    label: "Date of birth and gender",
    examples: "Date of birth, gender",
    purpose:
      "Confirming your identity when records are merged, and statutory registers.",
    retention: "personal",
  },
  {
    group: "personal",
    label: "Address and emergency contact",
    examples: "Home address, emergency contact name and phone",
    purpose:
      "Reaching you or your contact in an emergency, and official letters.",
    retention: "personal",
  },
  {
    group: "identity",
    label: "Identity numbers",
    examples: "PAN, Aadhaar (encrypted)",
    purpose:
      "Tax and statutory filings done by the payroll provider from our payroll inputs.",
    retention: "payroll",
  },
  {
    group: "bank",
    label: "Bank account",
    examples: "Account number (encrypted), IFSC",
    purpose: "Paying your salary into the right account.",
    retention: "payroll",
  },
  {
    group: "salary",
    label: "Salary",
    examples: "Monthly gross (encrypted), approvals of changes",
    purpose:
      "Payroll inputs sent to the payroll provider. We never calculate deductions.",
    retention: "payroll",
  },
  {
    group: "leave",
    label: "Leave and attendance",
    examples: "Leave requests, balances, attendance marks",
    purpose:
      "Approving leave and preparing payroll inputs (working and loss-of-pay days).",
    retention: "payroll",
  },
];
