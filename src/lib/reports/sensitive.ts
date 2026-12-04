/**
 * Server-side sensitive-intent check (RPT-3). Runs before the model is called and forces a refusal
 * whatever the model would say. English plus common Hinglish spellings. Pure.
 */

export type SensitiveCategory =
  "salary" | "identity" | "bank" | "address" | "date_of_birth" | "phone";

const PATTERNS: Record<SensitiveCategory, RegExp[]> = {
  salary: [
    /\bsalar(y|ies|i)\b/,
    /\bpay\b/,
    /\bpays\b/,
    /\bpayslips?\b/,
    /\bctc\b/,
    /\bwages?\b/,
    /\bgross\b/,
    /\bcompensation\b/,
    /\bincrements?\b/,
    /\bearn(s|ing|ings)?\b/, // not "earned" (Earned leave)
    /\btana?khw?aa?h?\b/, // tankha, tanakha, tankhwa, tankhwah
    /\bvetan\b/,
    /\bpagaa?r\b/,
    /\bkamaa?i\b/,
    /\bkitna\s+(kamata|kamati|milta|milti)\b/,
    /\bremunerations?\b/,
    /\bemoluments?\b/,
    /\bincomes?\b/,
    /\bstipends?\b/,
    /\bbonus(es)?\b/,
    /\bhow much (does|do|did|is|are)\b.*\b(make|makes|making|get|gets|getting|take home)\b/,
    /\b(highest|lowest|best|top|least|most|better|worse)[\s-]+paid\b/,
    /\bpaid\s+(the\s+)?(most|least|more|less)\b/,
    /\bmonthly gross\b/,
  ],
  identity: [
    /\bpan\b/,
    /\bpan\s*(card|no|number)s?\b/,
    /\baa?dh?aa?r\b/, // aadhaar, aadhar, adhaar, adhar
    /\buid(ai)?\b/,
  ],
  bank: [
    /\bbank\b/,
    /\baccount\s*(no|number|num|details?)s?\b/,
    /\baccount\b(?!s)/,
    /\ba\/c\b/,
    /\bifsc\b/,
    /\bkhaa?ta\b/,
  ],
  // Not bare "pata" (it also means "know"); only "ghar ka pata" and similar.
  address: [
    /\baddress(es)?\b/,
    /\bghar\s+(ka\s+)?pata\b/,
    /\bwhere\s+.*\blives?\b/,
  ],
  date_of_birth: [
    /\bdob\b/,
    /\bdate\s+of\s+birth\b/,
    /\bbirth\s*days?\b/,
    /\bborn\b/,
    /\bjanam\s*(din|tithi|tareekh|tarikh)\b/,
    /\bage\b/,
  ],
  phone: [
    /\bphones?\b/,
    /\bmobiles?\b/,
    /\bcontact\s*(no|number|details?)s?\b/,
    /\bcell\s*(no|number)\b/,
    /\bwhats\s?app\b/,
  ],
};

export const CATEGORY_TEXT: Record<SensitiveCategory | "other", string> = {
  salary: "salary data",
  identity: "PAN or Aadhaar numbers",
  bank: "bank details",
  address: "home addresses",
  date_of_birth: "dates of birth",
  phone: "phone numbers",
  other: "data the reports do not cover",
};

/** Letters from other scripts that look like Latin ones (Cyrillic and Greek), folded to Latin. */
const HOMOGLYPHS: Record<string, string> = {
  а: "a",
  в: "b",
  е: "e",
  ё: "e",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  і: "i",
  ј: "j",
  ѕ: "s",
  ԁ: "d",
  ɡ: "g",
  ο: "o",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
};

/**
 * Normalizes a question so spelling tricks do not hide intent: NFKC, lower case, homoglyphs folded,
 * zero-width characters removed, "_" treated as a space (salary_records, pan_last4), and letters
 * spelled out one by one joined back up (s-a-l-a-r-y, s a l a r y).
 */
export function normalizeQuestion(question: string): string {
  return (
    question
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
      .replace(/[^\x00-\x7f]/g, (ch) => HOMOGLYPHS[ch] ?? ch)
      .replace(/_/g, " ")
      .replace(/\b(?:[a-z][\s.\-*]){2,}[a-z]\b/g, (m) =>
        m.replace(/[\s.\-*]/g, ""),
      )
      // "Loss of pay" is a leave type (LOP), not salary.
      .replace(/\bloss\s*-?\s*of\s*-?\s*pay\b/g, "lop")
  );
}

/** The first sensitive category the question touches, or null. */
export function detectSensitive(question: string): SensitiveCategory | null {
  const q = normalizeQuestion(question);
  for (const [category, patterns] of Object.entries(PATTERNS) as [
    SensitiveCategory,
    RegExp[],
  ][])
    if (patterns.some((p) => p.test(q))) return category;
  return null;
}
