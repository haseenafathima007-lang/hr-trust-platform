/** Masked display formats (PRV-2). Pure; safe for client components. */

export const maskIdentifier = (
  last4: string | null | undefined,
): string | null => (last4 ? `XXXX-XXXX-${last4}` : null);

/** Masked value for a nudge message or no-login page: enough to recognise, not enough to learn. */
export function maskForNudge(
  field: string,
  value: string | null | undefined,
): string {
  if (!value) return "not on file";
  switch (field) {
    case "pan":
    case "aadhaar":
    case "bank_account":
      return `XXXX-XXXX-${value.slice(-4)}`;
    case "phone":
    case "emergency_contact_phone":
      return `ending ${value.replace(/\D/g, "").slice(-4)}`;
    case "email": {
      const [local = "", domain = ""] = value.split("@");
      return `${local.slice(0, 1)}•••@${domain}`;
    }
    case "address":
      return `${value.slice(0, 6)}…`;
    case "emergency_contact_name":
      return `${value.slice(0, 1)}•••`;
    default:
      return value;
  }
}
