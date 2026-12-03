import type { Canonical, CanonicalField } from "./canonical";
import { matchHeader } from "./mapping";

export interface ScanExtraction {
  text: string;
  fields: Partial<Canonical>;
  confidence: "low";
}

/** Extra form-label variants that appear on printed joining forms but not as sheet headers. */
const FORM_LABELS: Record<string, CanonicalField> = {
  name: "full_name",
  "name in full": "full_name",
  "applicant name": "full_name",
  mobile: "phone",
  "mobile no": "phone",
  "bank a/c": "bank_account",
  "bank a/c no": "bank_account",
  "date of birth": "date_of_birth",
};

/**
 * "Label <sep> value". Separators include common OCR misreads of a colon (©, ®, ¢, », •).
 * Stray symbols inside the label are tolerated because matchHeader() strips punctuation.
 */
const LINE_RE = /^\s*(\p{L}[^:;|=©®¢»•\n]{0,48}?)\s*[:;|=©®¢»•]+\s*(.+?)\s*$/u;

function labelField(label: string): CanonicalField | null {
  const key = label
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "")
    .trim();
  return FORM_LABELS[key] ?? matchHeader(label);
}

/**
 * Regex key-value extractor for OCR text ("Label: value" per line). Returns raw strings;
 * run them through normalizeRow() like sheet rows. The text is data and is never sent to a model.
 */
export function extractKeyValues(text: string): Partial<Canonical> {
  const fields: Partial<Canonical> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = LINE_RE.exec(line);
    if (!m) continue;
    const field = labelField(m[1] as string);
    const value = (m[2] as string).replace(/\s+/g, " ").trim();
    if (!field || !value || fields[field] !== undefined) continue;
    fields[field] = value;
  }
  return fields;
}

/** OCRs a scanned form image with tesseract.js, then extracts canonical fields. Server-only. */
export async function extractFromScan(
  buffer: Uint8Array,
): Promise<ScanExtraction> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(Buffer.from(buffer));
    return {
      text: data.text,
      fields: extractKeyValues(data.text),
      confidence: "low",
    };
  } finally {
    await worker.terminate();
  }
}
