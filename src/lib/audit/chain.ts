/**
 * Hash-chain verification for audit_log and access_log (PRV-6), recomputed in TypeScript.
 *
 * The SQL writers (append_audit / append_access, migration 0008) store
 *   hash = sha256_hex(prev_hash || jsonb_build_object(<row without id, prev_hash, hash>)::text)
 * with the first row per org using prev_hash = 'GENESIS'. `canonicalJson` reproduces PostgreSQL's
 * jsonb text output, so the same rules hold on both sides:
 *   - object keys ordered by byte length, then bytewise (how jsonb stores keys);
 *   - separators ", " between members and ": " after keys, arrays "[a, b]";
 *   - strings escaped as PostgreSQL's escape_json does: \" \\ \b \f \n \r \t, other control
 *     characters as \u00XX, everything else (including non-ASCII) as is;
 *   - timestamps as PostgreSQL's JSON form in UTC: "YYYY-MM-DDTHH:MM:SS[.ffffff]+00:00".
 * Nested jsonb values (audit before/after) are read from the database as text (`before::text`)
 * and embedded verbatim with `RawJson`: that text is already jsonb's canonical form, and parsing it
 * into JavaScript numbers could change how a number is written.
 */
import { createHash } from "node:crypto";

export class RawJson {
  constructor(readonly text: string) {}
}

export type CanonicalValue =
  | null
  | boolean
  | number
  | string
  | RawJson
  | CanonicalValue[]
  | { [key: string]: CanonicalValue };

function escapeString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20) out += "\\u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

/** jsonb key order: shorter keys first (in UTF-8 bytes), then bytewise. */
export function compareKeys(a: string, b: string): number {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length - bb.length || Buffer.compare(ab, bb);
}

export function canonicalJson(value: CanonicalValue): string {
  if (value === null) return "null";
  if (value instanceof RawJson) return value.text;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Non-finite number");
    return String(value);
  }
  if (typeof value === "string") return escapeString(value);
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(", ") + "]";
  const keys = Object.keys(value).sort(compareKeys);
  return (
    "{" +
    keys
      .map(
        (k) =>
          escapeString(k) + ": " + canonicalJson(value[k] as CanonicalValue),
      )
      .join(", ") +
    "}"
  );
}

/**
 * A timestamptz as PostgreSQL writes it in JSON with timezone UTC. Accepts the same instant in any
 * offset (as PostgREST may return it) and keeps microseconds, which Date would drop.
 */
export function pgTimestampUtc(input: string): string {
  const m = input.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/,
  );
  if (!m) throw new Error("Unexpected timestamp format");
  const [, y, mo, d, h, mi, s, frac = "", zone] = m;
  let offsetMinutes = 0;
  if (zone !== "Z") {
    const sign = zone!.startsWith("-") ? -1 : 1;
    const digits = zone!.slice(1).replace(":", "");
    offsetMinutes =
      sign *
      (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0));
  }
  const utc = new Date(
    Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(s),
    ) -
      offsetMinutes * 60_000,
  );
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const fraction = frac.replace(/0+$/, "");
  return (
    `${pad(utc.getUTCFullYear(), 4)}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}` +
    `T${pad(utc.getUTCHours())}:${pad(utc.getUTCMinutes())}:${pad(utc.getUTCSeconds())}` +
    (fraction ? `.${fraction}` : "") +
    "+00:00"
  );
}

export interface AuditRow {
  id: number;
  org_id: string;
  actor_id: string | null;
  entity: string | null;
  entity_id: string | null;
  action: string | null;
  /** jsonb as text (`before::text`), or null. */
  before: string | null;
  after: string | null;
  created_at: string;
  prev_hash: string;
  hash: string;
}

export interface AccessRow {
  id: number;
  org_id: string;
  actor_id: string | null;
  subject_employee_id: string | null;
  field_name: string | null;
  action: string | null;
  reason: string | null;
  created_at: string;
  prev_hash: string;
  hash: string;
}

const raw = (text: string | null) => (text === null ? null : new RawJson(text));

/** The canonical content string hashed after prev_hash, per table. */
export function rowContent(
  table: "audit_log" | "access_log",
  row: AuditRow | AccessRow,
): string {
  if (table === "audit_log") {
    const r = row as AuditRow;
    return canonicalJson({
      org_id: r.org_id,
      actor_id: r.actor_id,
      entity: r.entity,
      entity_id: r.entity_id,
      action: r.action,
      before: raw(r.before),
      after: raw(r.after),
      created_at: pgTimestampUtc(r.created_at),
    });
  }
  const r = row as AccessRow;
  return canonicalJson({
    org_id: r.org_id,
    actor_id: r.actor_id,
    subject_employee_id: r.subject_employee_id,
    field_name: r.field_name,
    action: r.action,
    reason: r.reason,
    created_at: pgTimestampUtc(r.created_at),
  });
}

export const rowHash = (prevHash: string, content: string) =>
  createHash("sha256")
    .update(prevHash + content, "utf8")
    .digest("hex");

export interface ChainResult {
  ok: boolean;
  firstBrokenId: number | null;
  entries: number;
}

/**
 * Walks rows in id order. A row is broken when its prev_hash is not the previous row's hash
 * ('GENESIS' for the first) or its hash does not match its content.
 */
export class ChainVerifier {
  private expectedPrev = "GENESIS";
  private broken: number | null = null;
  private count = 0;
  constructor(private readonly table: "audit_log" | "access_log") {}

  add(row: AuditRow | AccessRow): void {
    this.count++;
    if (this.broken === null) {
      const expected = rowHash(row.prev_hash, rowContent(this.table, row));
      if (row.prev_hash !== this.expectedPrev || row.hash !== expected)
        this.broken = row.id;
    }
    this.expectedPrev = row.hash;
  }

  result(): ChainResult {
    return {
      ok: this.broken === null,
      firstBrokenId: this.broken,
      entries: this.count,
    };
  }
}
