/** Upload validation for import batches (ING-1, SECURITY_MODEL T12). Pure; shared by server and client. */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 20;

export const ALLOWED_TYPES = {
  xlsx: {
    kind: "sheet",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  csv: { kind: "sheet", mime: "text/csv" },
  pdf: { kind: "scan", mime: "application/pdf" },
  png: { kind: "scan", mime: "image/png" },
  jpg: { kind: "scan", mime: "image/jpeg" },
} as const;

export type AllowedExtension = keyof typeof ALLOWED_TYPES;
export type FileKind = "sheet" | "scan";

export const ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export interface UploadIssue {
  /** Index of the file in the submitted list, or -1 for batch-level issues. */
  index: number;
  fileName: string;
  code:
    | "too_many_files"
    | "no_files"
    | "bad_type"
    | "too_large"
    | "empty"
    | "content_mismatch"
    | "macro_enabled";
  message: string;
}

export function extensionOf(fileName: string): AllowedExtension | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return Object.hasOwn(ALLOWED_TYPES, ext) ? (ext as AllowedExtension) : null;
}

const MAGIC: Record<Exclude<AllowedExtension, "csv">, number[]> = {
  xlsx: [0x50, 0x4b, 0x03, 0x04],
  pdf: [0x25, 0x50, 0x44, 0x46],
  png: [0x89, 0x50, 0x4e, 0x47],
  jpg: [0xff, 0xd8, 0xff],
};

/** True when the first bytes match the declared extension (CSV must be text without NUL bytes). */
export function contentMatches(
  ext: AllowedExtension,
  head: Uint8Array,
): boolean {
  if (ext === "csv") return !head.includes(0);
  return MAGIC[ext].every((byte, i) => head[i] === byte);
}

const MACRO_EXTENSIONS = /\.(xlsm|xltm|xlsb|xlam|xls|docm)$/i;

/**
 * True when a workbook carries a VBA project or a macro-enabled content type. File names inside the
 * ZIP container are stored as plain ASCII, so a renamed .xlsm still shows these markers.
 */
export function hasMacros(bytes: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(bytes);
  return /vbaProject\.bin|vbaProjectSignature|macroEnabled|application\/vnd\.ms-excel\.sheet\.macro/i.test(
    text,
  );
}

/** Checks names and sizes (client and server). Pass `head` (first bytes) to also check content (server). */
export function validateUploads(
  files: readonly {
    name: string;
    size: number;
    head?: Uint8Array;
    /** Whole file (server, workbooks): checked for macros. */
    bytes?: Uint8Array;
  }[],
): UploadIssue[] {
  const issues: UploadIssue[] = [];
  if (files.length === 0)
    issues.push({
      index: -1,
      fileName: "",
      code: "no_files",
      message: "Choose at least one file.",
    });
  if (files.length > MAX_FILES)
    issues.push({
      index: -1,
      fileName: "",
      code: "too_many_files",
      message: `Upload at most ${MAX_FILES} files per batch.`,
    });
  files.forEach((file, index) => {
    const ext = extensionOf(file.name);
    const base = { index, fileName: file.name };
    if (!ext && MACRO_EXTENSIONS.test(file.name)) {
      issues.push({
        ...base,
        code: "macro_enabled",
        message:
          "Macro-enabled or legacy Excel files are not accepted. Save the sheet as .xlsx and try again.",
      });
      return;
    }
    if (!ext) {
      issues.push({
        ...base,
        code: "bad_type",
        message: "Only .xlsx, .csv, .pdf, .png and .jpg files are allowed.",
      });
      return;
    }
    if (file.size === 0)
      issues.push({ ...base, code: "empty", message: "The file is empty." });
    else if (file.size > MAX_FILE_BYTES)
      issues.push({
        ...base,
        code: "too_large",
        message: "Files must be 10 MB or smaller.",
      });
    else if (file.head && !contentMatches(ext, file.head))
      issues.push({
        ...base,
        code: "content_mismatch",
        message: "The file content does not match its extension.",
      });
    else if (ext === "xlsx" && file.bytes && hasMacros(file.bytes))
      issues.push({
        ...base,
        code: "macro_enabled",
        message:
          "This workbook contains macros. Save it as a plain .xlsx without macros and try again.",
      });
  });
  return issues;
}

/** Storage-safe object name: index prefix keeps names unique, unsafe characters become "_". */
export function storageName(index: number, fileName: string): string {
  const safe = fileName
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._]+/, "")
    .slice(-100);
  return `${String(index + 1).padStart(2, "0")}-${safe || "file"}`;
}
