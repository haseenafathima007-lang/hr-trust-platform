/** Quick client-side checks for instant feedback. The server re-validates with the Phase 2 normalizers. */
export function clientValidate(field: string, raw: string): string | null {
  const v = raw.trim();
  if (!v) return "Enter a value.";
  const compact = v.replace(/[\s-]+/g, "");
  switch (field) {
    case "pan":
      return /^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(compact)
        ? null
        : "PAN must look like AAAAA9999A.";
    case "aadhaar":
      return /^[0-9]{12}$/.test(compact) ? null : "Aadhaar must be 12 digits.";
    case "bank_account":
      return /^[0-9]{9,18}$/.test(compact)
        ? null
        : "Bank account must be 9 to 18 digits.";
    case "ifsc":
      return /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(compact)
        ? null
        : "IFSC must look like AAAA0XXXXXX.";
    case "phone":
    case "emergency_contact_phone":
      return /^\+?[0-9]{10,15}$/.test(v.replace(/[\s()-]+/g, ""))
        ? null
        : "Enter a 10-digit mobile number or +country code.";
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
        ? null
        : "Enter a valid email address.";
    default:
      return v.length > 500 ? "Keep it under 500 characters." : null;
  }
}

export const inputTypeFor = (
  field: string,
): "text" | "email" | "tel" | "date" =>
  field === "email"
    ? "email"
    : field.includes("phone")
      ? "tel"
      : field.startsWith("date_")
        ? "date"
        : "text";
