import "server-only";
import { randomUUID } from "node:crypto";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database, Json } from "@/lib/db/types";
import {
  readIngestCandidates,
  readIngestRows,
  readIngestSnapshot,
} from "@/lib/audit";
import { AppError } from "@/lib/http";
import {
  CANONICAL_FIELDS,
  CanonicalFieldSchema,
  SENSITIVE_FIELDS,
  type Canonical,
  type CanonicalField,
} from "./canonical";
import {
  buildGolden,
  type GoldenRecord,
  type Provenance,
  type SourceRow,
} from "./golden";
import { maskSample, proposeMapping, type ColumnMapping } from "./mapping";
import { normalizeRow, type FieldIssue } from "./normalize";
import { extractFromScan } from "./ocr";
import { parseSheet } from "./parse";
import {
  planBatch,
  type ClusterPlan,
  type ExistingCandidate,
  type IngestRow,
} from "./plan";
import {
  displayValue,
  fromTokens,
  hashSensitive,
  isSealed,
  sealRaw,
  sealValues,
  tokenize,
  type FieldValue,
  type FieldValues,
  type Sealed,
} from "./seal";
import {
  ALLOWED_TYPES,
  MAX_FILE_BYTES,
  extensionOf,
  storageName,
  validateUploads,
} from "./upload";

type Client = SupabaseClient<Database>;

/** The signed-in HR/admin user's client (RLS applies) plus their identity. */
export interface IngestContext {
  supabase: Client;
  orgId: string;
  employeeId: string;
}

const BUCKET = "imports";
const INSERT_CHUNK = 200;

// ---------- errors ----------

function fromDb(error: PostgrestError | null, what: string): void {
  if (!error) return;
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", `${what} not found`, 404);
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  throw new AppError("INTERNAL", `${what} failed`, 500);
}

const notFound = (what: string) =>
  new AppError("NOT_FOUND", `${what} not found`, 404);
const conflict = (message: string) => new AppError("CONFLICT", message, 409);
const invalid = (message: string) =>
  new AppError("VALIDATION_FAILED", message, 422);

// ---------- snapshots ----------

const ProvenanceRowSchema = z.object({
  field_name: z.string(),
  source: z.string(),
  source_ref: z.unknown().nullable(),
  confidence: z.enum(["high", "medium", "low"]).nullable(),
  verified_at: z.string().nullable(),
});
const SnapshotSchema = z.object({
  employee: z.record(z.string(), z.unknown()),
  sensitive: z.record(z.string(), z.unknown()).nullable(),
  provenance: z.array(ProvenanceRowSchema),
});
type Snapshot = z.infer<typeof SnapshotSchema>;

async function snapshot(
  ctx: IngestContext,
  employeeId: string,
): Promise<Snapshot> {
  const { data, error } = await readIngestSnapshot(ctx.supabase, employeeId);
  fromDb(error, "Employee");
  if (!data) throw notFound("Employee");
  return SnapshotSchema.parse(data);
}

const EMPLOYEE_COLUMNS = [
  "employee_code",
  "full_name",
  "email",
  "phone",
  "date_of_birth",
  "gender",
  "designation",
  "location",
  "date_of_joining",
  "date_of_exit",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const satisfies readonly CanonicalField[];
const EMPLOYEE_COLUMN_SET: ReadonlySet<CanonicalField> = new Set(
  EMPLOYEE_COLUMNS,
);
/** Canonical fields the importer writes to an employee record. */
const WRITABLE_FIELDS: ReadonlySet<CanonicalField> = new Set<CanonicalField>([
  ...EMPLOYEE_COLUMNS,
  "department",
  "pan",
  "aadhaar",
  "bank_account",
  "ifsc",
]);

type ExistingValue =
  string | { last4: string | null; hash: string | null } | null;

function existingValue(
  snap: Snapshot,
  field: CanonicalField,
  departments: Departments,
): ExistingValue {
  const s = snap.sensitive ?? {};
  const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  switch (field) {
    case "department": {
      const id = str(snap.employee.department_id);
      return id ? (departments.nameById.get(id) ?? null) : null;
    }
    case "pan":
      return str(s.pan_enc)
        ? { last4: str(s.pan_last4), hash: str(s.pan_hash) }
        : null;
    case "aadhaar":
      return str(s.aadhaar_enc)
        ? { last4: str(s.aadhaar_last4), hash: null }
        : null;
    case "bank_account":
      return str(s.bank_account_enc)
        ? { last4: str(s.bank_account_last4), hash: str(s.bank_account_hash) }
        : null;
    case "ifsc":
      return str(s.ifsc);
    default:
      return EMPLOYEE_COLUMN_SET.has(field) ? str(snap.employee[field]) : null;
  }
}

function sameValue(existing: ExistingValue, incoming: FieldValue): boolean {
  if (existing === null) return false;
  if (typeof existing === "string" || typeof incoming === "string")
    return (
      typeof existing === "string" &&
      typeof incoming === "string" &&
      existing === incoming
    );
  if (existing.hash && incoming.hash) return existing.hash === incoming.hash;
  return !!existing.last4 && existing.last4 === incoming.last4;
}

const CONFIDENCE_RANK = { low: 1, medium: 2, high: 3 } as const;

// ---------- departments ----------

interface Departments {
  idByName: Map<string, string>;
  nameById: Map<string, string>;
}

async function ensureDepartments(
  ctx: IngestContext,
  names: Iterable<string>,
): Promise<Departments> {
  const load = async () => {
    const { data, error } = await ctx.supabase
      .from("departments")
      .select("id,name")
      .eq("org_id", ctx.orgId);
    fromDb(error, "Department lookup");
    return data ?? [];
  };
  let rows = await load();
  const known = new Set(rows.map((d) => d.name.toLowerCase()));
  const missing = [
    ...new Set([...names].filter((n) => !known.has(n.toLowerCase()))),
  ];
  if (missing.length) {
    const { error } = await ctx.supabase
      .from("departments")
      .insert(missing.map((name) => ({ org_id: ctx.orgId, name })));
    fromDb(error, "Department insert");
    rows = await load();
  }
  return {
    idByName: new Map(rows.map((d) => [d.name.toLowerCase(), d.id])),
    nameById: new Map(rows.map((d) => [d.id, d.name])),
  };
}

// ---------- write payloads ----------

interface ProvenanceEntry {
  field_name: CanonicalField;
  source: "import_sheet" | "import_ocr";
  source_ref: { batch_id: string; file_name: string; row_number: number };
  confidence: "high" | "medium" | "low";
}

interface WritePayload {
  employee: Record<string, string>;
  sensitive: Record<string, string>;
  provenance: ProvenanceEntry[];
}

function emptyPayload(): WritePayload {
  return { employee: {}, sensitive: {}, provenance: [] };
}

function putField(
  out: WritePayload,
  field: CanonicalField,
  value: FieldValue,
  prov: Provenance | undefined,
  departments: Departments,
): void {
  if (!WRITABLE_FIELDS.has(field)) return;
  if (field === "department") {
    const id =
      typeof value === "string"
        ? departments.idByName.get(value.toLowerCase())
        : undefined;
    if (!id) return;
    out.employee.department_id = id;
  } else if (EMPLOYEE_COLUMN_SET.has(field) && typeof value === "string") {
    out.employee[field] = value;
  } else if (field === "ifsc" && typeof value === "string") {
    out.sensitive.ifsc = value;
  } else if (isSealed(value)) {
    const prefix = field === "bank_account" ? "bank_account" : field;
    out.sensitive[`${prefix}_enc`] = value.enc;
    if (value.last4) out.sensitive[`${prefix}_last4`] = value.last4;
    if (field === "pan" || field === "bank_account")
      out.sensitive[`${prefix}_hash`] = value.hash;
  } else {
    return;
  }
  if (prov && prov.kind !== "existing") {
    out.provenance.push({
      field_name: field,
      source: prov.kind === "scan" ? "import_ocr" : "import_sheet",
      source_ref: {
        batch_id: prov.batchId,
        file_name: prov.fileName,
        row_number: prov.rowNumber,
      },
      confidence: prov.confidence,
    });
  }
}

function createPayload(
  values: FieldValues,
  golden: GoldenRecord,
  departments: Departments,
): WritePayload {
  const out = emptyPayload();
  for (const [field, value] of Object.entries(values) as [
    CanonicalField,
    FieldValue,
  ][]) {
    putField(out, field, value, golden.provenance[field], departments);
  }
  return out;
}

/**
 * Fields to write when linking to an existing employee. "auto": fill empty fields, replace only
 * lower-confidence values, and report differing sensitive values as conflicts instead of writing.
 * "manual": HR's per-field choices ("incoming" replaces), empty fields are filled.
 */
function linkPayload(
  snap: Snapshot,
  values: FieldValues,
  golden: GoldenRecord,
  departments: Departments,
  mode:
    | { kind: "auto" }
    | {
        kind: "manual";
        choices: Partial<Record<CanonicalField, "existing" | "incoming">>;
      },
): WritePayload & { sensitiveConflicts: CanonicalField[] } {
  const out = { ...emptyPayload(), sensitiveConflicts: [] as CanonicalField[] };
  const confidenceOf = (field: CanonicalField) =>
    snap.provenance.find((p) => p.field_name === field)?.confidence ?? "high";
  for (const [field, value] of Object.entries(values) as [
    CanonicalField,
    FieldValue,
  ][]) {
    if (!WRITABLE_FIELDS.has(field)) continue;
    const existing = existingValue(snap, field, departments);
    const prov = golden.provenance[field];
    let take = false;
    if (existing === null) take = true;
    else if (sameValue(existing, value)) take = false;
    else if (mode.kind === "manual") take = mode.choices[field] === "incoming";
    else if (SENSITIVE_FIELDS.has(field) || field === "ifsc")
      out.sensitiveConflicts.push(field);
    else
      take =
        CONFIDENCE_RANK[confidenceOf(field)] <
        CONFIDENCE_RANK[prov?.confidence ?? "low"];
    if (take) putField(out, field, value, prov, departments);
  }
  return out;
}

// ---------- conflicts for review_items (masked) ----------

export interface ConflictEntry {
  field: CanonicalField;
  existing: string | null;
  incoming: string | null;
  existing_source: string | null;
  incoming_source: string | null;
}

function sourceLabel(ref: unknown): string | null {
  const r = z
    .object({ file_name: z.string(), row_number: z.number() })
    .safeParse(ref);
  return r.success ? `${r.data.file_name}, row ${r.data.row_number}` : null;
}

function existingDisplay(
  field: CanonicalField,
  existing: ExistingValue,
): string | null {
  if (existing === null) return null;
  return typeof existing === "string"
    ? displayValue(field, existing)
    : displayValue(field, { last4: existing.last4 });
}

function computeConflicts(
  snap: Snapshot,
  values: FieldValues,
  golden: GoldenRecord,
  departments: Departments,
): ConflictEntry[] {
  const out: ConflictEntry[] = [];
  for (const [field, value] of Object.entries(values) as [
    CanonicalField,
    FieldValue,
  ][]) {
    if (!WRITABLE_FIELDS.has(field)) continue;
    const existing = existingValue(snap, field, departments);
    if (existing === null || sameValue(existing, value)) continue;
    const prov = golden.provenance[field];
    out.push({
      field,
      existing: existingDisplay(field, existing),
      incoming: displayValue(field, value),
      existing_source:
        sourceLabel(
          snap.provenance.find((p) => p.field_name === field)?.source_ref,
        ) ?? "Existing record",
      incoming_source: prov ? `${prov.fileName}, row ${prov.rowNumber}` : null,
    });
  }
  return out;
}

// ---------- batches ----------

export async function createBatch(
  ctx: IngestContext,
  files: File[],
): Promise<{ batchId: string }> {
  const heads = await Promise.all(
    files.map(async (f) => new Uint8Array(await f.slice(0, 8).arrayBuffer())),
  );
  // Workbooks are read whole (≤ 10 MB) to refuse macro-enabled files renamed to .xlsx.
  const bodies = await Promise.all(
    files.map(async (f) =>
      extensionOf(f.name) === "xlsx" && f.size <= MAX_FILE_BYTES
        ? new Uint8Array(await f.arrayBuffer())
        : undefined,
    ),
  );
  const issues = validateUploads(
    files.map((f, i) => ({
      name: f.name,
      size: f.size,
      head: heads[i],
      bytes: bodies[i],
    })),
  );
  if (issues.length) throw invalid("One or more files were rejected.");

  const batchId = randomUUID();
  const { error } = await ctx.supabase.from("import_batches").insert({
    id: batchId,
    org_id: ctx.orgId,
    uploaded_by: ctx.employeeId,
    status: "uploaded",
  });
  fromDb(error, "Batch create");
  try {
    for (const [i, file] of files.entries()) {
      const ext = extensionOf(file.name);
      if (!ext) throw invalid("Unsupported file type.");
      const type = ALLOWED_TYPES[ext];
      const path = `${ctx.orgId}/${batchId}/${storageName(i, file.name)}`;
      const upload = await ctx.supabase.storage
        .from(BUCKET)
        .upload(path, file, { contentType: type.mime, upsert: false });
      if (upload.error)
        throw new AppError("INTERNAL", "File upload failed", 500);
      const row = await ctx.supabase.from("import_files").insert({
        org_id: ctx.orgId,
        batch_id: batchId,
        file_name: file.name.slice(0, 255),
        mime_type: type.mime,
        storage_path: path,
        kind: type.kind,
      });
      fromDb(row.error, "File record");
    }
    const done = await ctx.supabase
      .from("import_batches")
      .update({ status: "mapping" })
      .eq("id", batchId);
    fromDb(done.error, "Batch update");
    const audit = await ctx.supabase.rpc("append_audit_self", {
      p_entity: "import_batch",
      p_entity_id: batchId,
      p_action: "import_created",
      p_before: null,
      p_after: { file_count: files.length },
    });
    fromDb(audit.error, "Audit");
  } catch (e) {
    await ctx.supabase
      .from("import_batches")
      .update({ status: "failed" })
      .eq("id", batchId);
    throw e;
  }
  return { batchId };
}

export const BatchStatsSchema = z.object({
  rows_read: z.number(),
  created: z.number(),
  auto_linked: z.number(),
  in_review: z.number(),
  discarded: z.number(),
  errors: z.number(),
  duration_ms: z.number(),
  open_review: z.number().optional(),
});
export type BatchStats = z.infer<typeof BatchStatsSchema>;

export async function listBatches(ctx: IngestContext, limit = 50) {
  const { data, error } = await ctx.supabase
    .from("import_batches")
    .select("id,status,stats,created_at,completed_at")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(limit);
  fromDb(error, "Batch list");
  const ids = (data ?? []).map((b) => b.id);
  const files = ids.length
    ? await ctx.supabase
        .from("import_files")
        .select("batch_id")
        .in("batch_id", ids)
    : { data: [], error: null };
  fromDb(files.error, "File list");
  return (data ?? []).map((b) => ({
    id: b.id,
    status: b.status,
    createdAt: b.created_at,
    completedAt: b.completed_at,
    fileCount: (files.data ?? []).filter((f) => f.batch_id === b.id).length,
    stats: BatchStatsSchema.safeParse(b.stats).data ?? null,
  }));
}

export async function getBatch(ctx: IngestContext, batchId: string) {
  const { data, error } = await ctx.supabase
    .from("import_batches")
    .select("id,status,stats,column_mapping,created_at,completed_at")
    .eq("org_id", ctx.orgId)
    .eq("id", batchId)
    .maybeSingle();
  fromDb(error, "Batch");
  if (!data) throw notFound("Batch");
  const files = await ctx.supabase
    .from("import_files")
    .select("id,file_name,kind,mime_type,storage_path,created_at")
    .eq("batch_id", batchId)
    .order("storage_path");
  fromDb(files.error, "Batch files");
  return {
    id: data.id,
    status: data.status,
    createdAt: data.created_at,
    completedAt: data.completed_at,
    stats: BatchStatsSchema.safeParse(data.stats).data ?? null,
    columnMapping: data.column_mapping,
    files: (files.data ?? []).map((f) => ({
      id: f.id,
      fileName: f.file_name,
      kind: (f.kind ?? "sheet") as "sheet" | "scan",
      mimeType: f.mime_type,
      storagePath: f.storage_path,
    })),
  };
}

async function download(ctx: IngestContext, path: string): Promise<Uint8Array> {
  const { data, error } = await ctx.supabase.storage
    .from(BUCKET)
    .download(path);
  if (error || !data)
    throw new AppError("INTERNAL", "File download failed", 500);
  return new Uint8Array(await data.arrayBuffer());
}

// ---------- mapping ----------

const MappingSchema = z.record(z.string(), CanonicalFieldSchema.nullable());
const StoredMappingSchema = z.object({
  files: z.record(
    z.string(),
    z.object({
      fileName: z.string(),
      headers: z.array(z.string()),
      mapping: MappingSchema,
      source: z.enum(["ai", "rules"]),
      notes: z.string().optional(),
      sample: z.array(z.record(z.string(), z.string())),
      confirmed: z.boolean().default(false),
    }),
  ),
});
type StoredMapping = z.infer<typeof StoredMappingSchema>;

export interface MappingView {
  batchId: string;
  status: string;
  source: "ai" | "rules";
  mapping: Record<string, ColumnMapping>;
  files: {
    fileId: string;
    fileName: string;
    source: "ai" | "rules";
    notes?: string;
    headers: string[];
    sample: Record<string, string>[];
  }[];
  scanFiles: { fileId: string; fileName: string }[];
}

function mappingView(
  batch: Awaited<ReturnType<typeof getBatch>>,
  stored: StoredMapping,
): MappingView {
  const files = Object.entries(stored.files).map(([fileId, f]) => ({
    fileId,
    fileName: f.fileName,
    source: f.source,
    notes: f.notes,
    headers: f.headers,
    sample: f.sample,
  }));
  return {
    batchId: batch.id,
    status: batch.status,
    source:
      files.length > 0 && files.every((f) => f.source === "ai")
        ? "ai"
        : "rules",
    mapping: Object.fromEntries(
      Object.entries(stored.files).map(([id, f]) => [id, f.mapping]),
    ),
    files,
    scanFiles: batch.files
      .filter((f) => f.kind === "scan")
      .map((f) => ({ fileId: f.id, fileName: f.fileName })),
  };
}

export async function getProposedMapping(
  ctx: IngestContext,
  batchId: string,
): Promise<MappingView> {
  const batch = await getBatch(ctx, batchId);
  const stored = StoredMappingSchema.safeParse(batch.columnMapping);
  if (stored.success) return mappingView(batch, stored.data);
  if (batch.status !== "mapping")
    throw conflict("This batch is not waiting for a mapping.");

  const files: StoredMapping["files"] = {};
  for (const file of batch.files.filter((f) => f.kind === "sheet")) {
    let sheet;
    try {
      sheet = parseSheet(await download(ctx, file.storagePath), file.fileName);
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw invalid("A spreadsheet could not be read.");
    }
    const proposal = await proposeMapping(sheet.headers, sheet.rows);
    files[file.id] = {
      fileName: file.fileName,
      headers: sheet.headers,
      mapping: proposal.mapping,
      source: proposal.source,
      notes: proposal.notes,
      sample: maskSample(sheet.rows),
      confirmed: false,
    };
  }
  const value: StoredMapping = { files };
  const { error } = await ctx.supabase
    .from("import_batches")
    .update({ column_mapping: value as unknown as Json })
    .eq("id", batchId);
  fromDb(error, "Mapping save");
  return mappingView(batch, value);
}

// ---------- processing ----------

interface StoredRow {
  id: string;
  row: IngestRow;
  raw: Record<string, unknown>;
  issues: (FieldIssue | { field: null; code: string; message: string })[];
}

const hashers = {
  pan: (v: string) => hashSensitive("pan", v),
  bank: (v: string) => hashSensitive("bank_account", v),
};

async function loadCandidates(
  ctx: IngestContext,
  rows: readonly IngestRow[],
): Promise<ExistingCandidate[]> {
  const set = (
    pick: (v: Partial<Canonical>) => string | undefined,
    map: (s: string) => string = (s) => s,
  ) => [
    ...new Set(
      rows
        .map((r) => pick(r.values))
        .filter((v): v is string => !!v)
        .map(map),
    ),
  ];
  const { data, error } = await readIngestCandidates(ctx.supabase, {
    p_emails: set((v) => v.email),
    p_phones: set((v) => v.phone),
    p_codes: set((v) => v.employee_code),
    p_pan_hashes: set((v) => v.pan, hashers.pan),
    p_bank_hashes: set((v) => v.bank_account, hashers.bank),
    p_dobs: set((v) => v.date_of_birth),
  });
  fromDb(error, "Candidate lookup");
  return (data ?? []) as ExistingCandidate[];
}

async function apply(
  ctx: IngestContext,
  payload: Record<string, unknown>,
): Promise<void> {
  const { error } = await ctx.supabase.rpc("ingest_apply", {
    p: payload as Json,
  });
  fromDb(error, "Import step");
}

async function applyPlan(
  ctx: IngestContext,
  batchId: string,
  plan: ClusterPlan,
  stored: readonly StoredRow[],
  departments: Departments,
  managers: Map<string, string>,
): Promise<void> {
  const rowId = (i: number) => (stored[i] as StoredRow).id;
  if (plan.kind === "error") {
    const { error } = await ctx.supabase
      .from("import_rows")
      .update({ status: "error" })
      .in("id", plan.rows.map(rowId));
    fromDb(error, "Row update");
    return;
  }
  const values = sealValues(plan.golden.values);

  if (plan.kind === "review") {
    let conflicts: ConflictEntry[] = [];
    if (plan.candidate)
      conflicts = computeConflicts(
        await snapshot(ctx, plan.candidate.employeeId),
        values,
        plan.golden,
        departments,
      );
    await apply(ctx, {
      kind: "review",
      batch_id: batchId,
      rows: plan.rows.map((i) => ({
        id: rowId(i),
        status: "in_review",
        match_score: plan.score,
      })),
      review: [
        {
          row_id: rowId(plan.rows[0] as number),
          candidate_employee_id: plan.candidate?.employeeId ?? null,
          score: plan.score,
          conflicts,
        },
      ],
    });
    return;
  }

  if (plan.kind === "create") {
    const payload = createPayload(values, plan.golden, departments);
    await apply(ctx, {
      kind: "create",
      batch_id: batchId,
      employee_id: plan.employeeId,
      ...payload,
      rows: plan.rows.map((i, j) => ({
        id: rowId(i),
        status: j === 0 ? "created" : "auto_linked",
        matched_employee_id: plan.employeeId,
      })),
      merge_row_id: rowId(plan.rows[0] as number),
    });
    if (plan.golden.values.manager_email)
      managers.set(plan.employeeId, plan.golden.values.manager_email);
    return;
  }

  // auto_link: never overwrite a differing sensitive value automatically; send it to review instead.
  const snap = await snapshot(ctx, plan.employeeId);
  const payload = linkPayload(snap, values, plan.golden, departments, {
    kind: "auto",
  });
  if (payload.sensitiveConflicts.length > 0) {
    await apply(ctx, {
      kind: "review",
      batch_id: batchId,
      rows: plan.rows.map((i) => ({
        id: rowId(i),
        status: "in_review",
        match_score: plan.score,
      })),
      review: [
        {
          row_id: rowId(plan.rows[0] as number),
          candidate_employee_id: plan.employeeId,
          score: plan.score,
          conflicts: computeConflicts(snap, values, plan.golden, departments),
        },
      ],
    });
    return;
  }
  await apply(ctx, {
    kind: "auto_link",
    batch_id: batchId,
    employee_id: plan.employeeId,
    employee: payload.employee,
    sensitive: payload.sensitive,
    provenance: payload.provenance,
    rows: plan.rows.map((i) => ({
      id: rowId(i),
      status: "auto_linked",
      matched_employee_id: plan.employeeId,
      match_score: plan.score,
    })),
    merge_row_id: rowId(plan.rows[0] as number),
  });
  if (plan.golden.values.manager_email && !snap.employee.manager_id)
    managers.set(plan.employeeId, plan.golden.values.manager_email);
}

/** Sets manager_id from manager_email once all rows are in (managers may appear later in the batch). */
async function assignManagers(
  ctx: IngestContext,
  managers: Map<string, string>,
): Promise<void> {
  if (managers.size === 0) return;
  const emails = [...new Set(managers.values())];
  // Email is not readable directly (0019); this returns ids only for emails we already hold.
  const { data, error } = await ctx.supabase.rpc(
    "ingest_employee_ids_by_email",
    { p_emails: emails },
  );
  fromDb(error, "Manager lookup");
  const byEmail = new Map<string, string>();
  for (const e of data ?? [])
    if (e.email && !byEmail.has(e.email)) byEmail.set(e.email, e.id);
  for (const [employeeId, email] of managers) {
    const managerId = byEmail.get(email);
    if (!managerId || managerId === employeeId) continue;
    const res = await ctx.supabase.rpc("ingest_write", {
      p_table: "employees",
      p_mode: "update",
      p_id: employeeId,
      p_values: { manager_id: managerId },
    });
    fromDb(res.error, "Manager update");
  }
}

const ConfirmSchema = z.record(z.string(), MappingSchema);

export async function confirmMappingAndProcess(
  ctx: IngestContext,
  batchId: string,
  mappingInput: Record<string, ColumnMapping>,
): Promise<BatchStats> {
  const started = Date.now();
  const confirmed = ConfirmSchema.parse(mappingInput);
  const batch = await getBatch(ctx, batchId);
  if (batch.status !== "mapping")
    throw conflict("This batch has already been processed.");
  // Ensures a proposal exists (and was stored) before applying the confirmed edits on top.
  await getProposedMapping(ctx, batchId);
  const proposed = StoredMappingSchema.parse(
    (await getBatch(ctx, batchId)).columnMapping,
  );

  for (const [fileId, mapping] of Object.entries(confirmed)) {
    const file = proposed.files[fileId];
    if (!file) throw invalid("Mapping refers to an unknown file.");
    if (Object.keys(mapping).some((h) => !file.headers.includes(h)))
      throw invalid("Mapping refers to an unknown column.");
  }
  const finalMapping: StoredMapping = {
    files: Object.fromEntries(
      Object.entries(proposed.files).map(([id, f]) => [
        id,
        {
          ...f,
          mapping: { ...f.mapping, ...(confirmed[id] ?? {}) },
          confirmed: true,
        },
      ]),
    ),
  };
  const start = await ctx.supabase
    .from("import_batches")
    .update({
      status: "processing",
      column_mapping: finalMapping as unknown as Json,
    })
    .eq("id", batchId)
    .eq("status", "mapping")
    .select("id");
  fromDb(start.error, "Batch update");
  if (!start.data?.length)
    throw conflict("This batch has already been processed.");

  try {
    const stored: StoredRow[] = [];
    for (const [fileIndex, file] of batch.files.entries()) {
      const bytes = await download(ctx, file.storagePath);
      const base = {
        fileId: file.id,
        fileName: file.fileName,
        batchId,
        recency: fileIndex,
      };
      if (file.kind === "sheet") {
        const mapping = finalMapping.files[file.id]?.mapping ?? {};
        const sheet = parseSheet(bytes, file.fileName);
        sheet.rows.forEach((raw, i) => {
          const n = normalizeRow(raw, mapping);
          stored.push({
            id: randomUUID(),
            row: {
              ...base,
              kind: "sheet",
              rowNumber: sheet.rowNumbers[i] as number,
              values: n.values,
              errors: n.errors,
              warnings: n.warnings,
            },
            raw: sealRaw(raw, mapping),
            issues: [...n.errors, ...n.warnings],
          });
        });
      } else if (extensionOf(file.fileName) === "pdf") {
        stored.push({
          id: randomUUID(),
          row: {
            ...base,
            kind: "scan",
            rowNumber: 1,
            values: {},
            errors: [],
            warnings: [],
          },
          raw: {},
          issues: [
            {
              field: null,
              code: "scan_unsupported",
              message:
                "PDF scans are not read yet. Upload the page as PNG or JPG.",
            },
          ],
        });
      } else {
        const scan = await extractFromScan(bytes);
        const identity = Object.fromEntries(
          Object.keys(scan.fields).map((f) => [f, f]),
        ) as ColumnMapping;
        const n = normalizeRow(scan.fields as Record<string, string>, identity);
        stored.push({
          id: randomUUID(),
          row: {
            ...base,
            kind: "scan",
            rowNumber: 1,
            values: n.values,
            errors: n.errors,
            warnings: n.warnings,
          },
          raw: sealRaw(scan.fields as Record<string, string>, identity),
          issues: [...n.errors, ...n.warnings],
        });
      }
    }

    const rows = stored.map((s) => s.row);
    const candidates = await loadCandidates(ctx, rows);
    const { plans, keys } = planBatch(rows, candidates, hashers, randomUUID);

    for (let i = 0; i < stored.length; i += INSERT_CHUNK) {
      const chunk = stored.slice(i, i + INSERT_CHUNK).map((s, j) => ({
        id: s.id,
        org_id: ctx.orgId,
        batch_id: batchId,
        file_id: s.row.fileId,
        row_number: s.row.rowNumber,
        raw: s.raw as Json,
        normalized: sealValues(s.row.values) as unknown as Json,
        validation_errors: s.issues as unknown as Json,
        cluster_key: keys[i + j] as string,
        status: "pending" as const,
      }));
      const { error } = await ctx.supabase.from("import_rows").insert(chunk);
      fromDb(error, "Row insert");
    }

    const departmentNames = plans.flatMap((p) =>
      "golden" in p && p.golden.values.department
        ? [p.golden.values.department]
        : [],
    );
    const departments = await ensureDepartments(ctx, departmentNames);
    const managers = new Map<string, string>();
    const order = { create: 0, auto_link: 1, review: 2, error: 3 } as const;
    for (const plan of [...plans].sort(
      (a, b) => order[a.kind] - order[b.kind],
    )) {
      await applyPlan(ctx, batchId, plan, stored, departments, managers);
    }
    await assignManagers(ctx, managers);

    const errors =
      stored.filter(
        (s) =>
          s.row.errors.length > 0 || s.issues.some((x) => x.field === null),
      ).length +
      plans
        .filter((p) => p.kind === "error" && p.reason === "no_name")
        .reduce((n, p) => n + p.rows.length, 0);
    return await refreshStats(ctx, batchId, {
      rows_read: stored.length,
      errors,
      duration_ms: Date.now() - started,
    });
  } catch (e) {
    await ctx.supabase
      .from("import_batches")
      .update({ status: "failed" })
      .eq("id", batchId);
    throw e;
  }
}

async function refreshStats(
  ctx: IngestContext,
  batchId: string,
  base?: Pick<BatchStats, "rows_read" | "errors" | "duration_ms">,
): Promise<BatchStats> {
  const batch = await getBatch(ctx, batchId);
  const previous = batch.stats;
  const rows = await ctx.supabase
    .from("import_rows")
    .select("status")
    .eq("batch_id", batchId)
    .range(0, 99_999);
  fromDb(rows.error, "Row counts");
  const items = await ctx.supabase
    .from("review_items")
    .select("status")
    .eq("batch_id", batchId)
    .range(0, 99_999);
  fromDb(items.error, "Review counts");
  const count = (status: string) =>
    (rows.data ?? []).filter((r) => r.status === status).length;
  const open = (items.data ?? []).filter((i) => i.status === "open").length;
  const stats: BatchStats = {
    rows_read: base?.rows_read ?? previous?.rows_read ?? rows.data?.length ?? 0,
    created: count("created"),
    auto_linked: count("auto_linked"),
    in_review: items.data?.length ?? 0,
    discarded: count("discarded"),
    errors: base?.errors ?? previous?.errors ?? 0,
    duration_ms: base?.duration_ms ?? previous?.duration_ms ?? 0,
    open_review: open,
  };
  const completed = open === 0;
  const { error } = await ctx.supabase
    .from("import_batches")
    .update({
      stats: stats as unknown as Json,
      status: completed ? "completed" : "review",
      completed_at: completed
        ? (batch.completedAt ?? new Date().toISOString())
        : null,
    })
    .eq("id", batchId);
  fromDb(error, "Batch stats");
  return stats;
}

export async function listRows(
  ctx: IngestContext,
  batchId: string,
  status: string | undefined,
  page: number,
  pageSize = 50,
) {
  let q = ctx.supabase
    .from("import_rows")
    .select("id,file_id,row_number,status,matched_employee_id,match_score", {
      count: "exact",
    })
    .eq("org_id", ctx.orgId)
    .eq("batch_id", batchId)
    .order("file_id")
    .order("row_number")
    .range(page * pageSize, page * pageSize + pageSize - 1);
  if (status)
    q = q.eq("status", status as Database["public"]["Enums"]["row_status"]);
  const { data, error, count } = await q;
  fromDb(error, "Rows");
  return { rows: data ?? [], page, pageSize, total: count ?? 0 };
}

// ---------- review ----------

const RowPayloadSchema = z.array(
  z.object({
    id: z.string(),
    batch_id: z.string(),
    file_id: z.string(),
    row_number: z.number(),
    normalized: z.unknown(),
    cluster_key: z.string().nullable(),
    status: z.string(),
  }),
);

async function rowPayload(ctx: IngestContext, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await readIngestRows(ctx.supabase, ids);
  fromDb(error, "Row payload");
  return RowPayloadSchema.parse(data ?? []);
}

async function batchFiles(ctx: IngestContext, batchId: string) {
  const { data, error } = await ctx.supabase
    .from("import_files")
    .select("id,file_name,kind,storage_path")
    .eq("batch_id", batchId)
    .order("storage_path");
  fromDb(error, "Batch files");
  return (data ?? []).map((f, i) => ({
    id: f.id,
    fileName: f.file_name,
    kind: (f.kind ?? "sheet") as "sheet" | "scan",
    recency: i,
  }));
}

/** Rows covered by a review item: in-review rows of the batch sharing the item row's cluster_key. */
async function reviewScope(
  ctx: IngestContext,
  item: { batch_id: string; row_id: string },
) {
  const ids = await ctx.supabase
    .from("import_rows")
    .select("id")
    .eq("batch_id", item.batch_id)
    .eq("status", "in_review")
    .range(0, 99_999);
  fromDb(ids.error, "Review rows");
  const payload = await rowPayload(ctx, [
    ...new Set([item.row_id, ...(ids.data ?? []).map((r) => r.id)]),
  ]);
  const key = payload.find((r) => r.id === item.row_id)?.cluster_key;
  const scope = payload.filter(
    (r) =>
      r.id === item.row_id ||
      (key && r.cluster_key === key && r.status === "in_review"),
  );
  const files = await batchFiles(ctx, item.batch_id);
  const sealed = new Map<string, Sealed>();
  const sources: SourceRow[] = scope.map((r) => {
    const t = tokenize(r.normalized);
    for (const [k, v] of t.sealed) sealed.set(k, v);
    const file = files.find((f) => f.id === r.file_id);
    return {
      values: t.values,
      fileName: file?.fileName ?? "",
      rowNumber: r.row_number,
      batchId: r.batch_id,
      kind: file?.kind ?? "sheet",
      recency: file?.recency ?? 0,
    };
  });
  const golden = buildGolden(sources);
  return { scope, golden, values: fromTokens(golden.values, sealed) };
}

const ReviewItemSchema = z.object({
  id: z.string(),
  batch_id: z.string(),
  row_id: z.string(),
  candidate_employee_id: z.string().nullable(),
  score: z.number().nullable(),
  conflicts: z.unknown(),
  status: z.string(),
  resolution: z.string().nullable(),
  created_at: z.string(),
});

const ConflictListSchema = z.array(
  z.object({
    field: z.string(),
    existing: z.string().nullable(),
    incoming: z.string().nullable(),
    existing_source: z.string().nullable(),
    incoming_source: z.string().nullable(),
  }),
);

export async function listReviewItems(
  ctx: IngestContext,
  opts: { status?: "open" | "resolved"; batchId?: string } = {},
) {
  let q = ctx.supabase
    .from("review_items")
    .select(
      "id,batch_id,row_id,candidate_employee_id,score,conflicts,status,resolution,created_at",
    )
    .eq("org_id", ctx.orgId)
    .order("created_at")
    .limit(500);
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.batchId) q = q.eq("batch_id", opts.batchId);
  const { data, error } = await q;
  fromDb(error, "Review list");
  const items = z.array(ReviewItemSchema).parse(data ?? []);
  const payload = await rowPayload(
    ctx,
    items.map((i) => i.row_id),
  );
  const candidateIds = [
    ...new Set(
      items.map((i) => i.candidate_employee_id).filter((x): x is string => !!x),
    ),
  ];
  const employees = candidateIds.length
    ? await ctx.supabase
        .from("employees")
        .select("id,full_name")
        .in("id", candidateIds)
    : { data: [], error: null };
  fromDb(employees.error, "Candidate names");
  const fileIds = [...new Set(payload.map((p) => p.file_id))];
  const files = fileIds.length
    ? await ctx.supabase
        .from("import_files")
        .select("id,file_name")
        .in("id", fileIds)
    : { data: [], error: null };
  fromDb(files.error, "File names");
  return items.map((item) => {
    const row = payload.find((p) => p.id === item.row_id);
    const incomingName = row
      ? (tokenize(row.normalized).values.full_name ?? null)
      : null;
    return {
      id: item.id,
      batchId: item.batch_id,
      status: item.status,
      resolution: item.resolution,
      score: item.score,
      // Field names and sources only: values (contact details, masked identifiers) appear on the
      // item page, whose read is written to the subject's access log (PRV-4).
      conflicts: (ConflictListSchema.safeParse(item.conflicts).data ?? []).map(
        (c) => ({
          field: c.field,
          existingSource: c.existing_source,
          incomingSource: c.incoming_source,
        }),
      ),
      personName: incomingName,
      candidateName:
        (employees.data ?? []).find((e) => e.id === item.candidate_employee_id)
          ?.full_name ?? null,
      candidateEmployeeId: item.candidate_employee_id,
      source: row
        ? {
            fileName:
              (files.data ?? []).find((f) => f.id === row.file_id)?.file_name ??
              "",
            rowNumber: row.row_number,
          }
        : null,
      createdAt: item.created_at,
    };
  });
}

async function loadItem(ctx: IngestContext, itemId: string) {
  const { data, error } = await ctx.supabase
    .from("review_items")
    .select(
      "id,batch_id,row_id,candidate_employee_id,score,conflicts,status,resolution,created_at",
    )
    .eq("org_id", ctx.orgId)
    .eq("id", itemId)
    .maybeSingle();
  fromDb(error, "Review item");
  if (!data) throw notFound("Review item");
  return ReviewItemSchema.parse(data);
}

export interface ReviewFieldRow {
  field: CanonicalField;
  existing: {
    value: string | null;
    source: string | null;
    verifiedAt: string | null;
  } | null;
  incoming: {
    value: string | null;
    fileName: string | null;
    rowNumber: number | null;
  };
  conflict: boolean;
}

/** Side-by-side comparison for /review/[id]. Sensitive values are masked; viewing logs access (rule 4). */
export async function getReviewItem(ctx: IngestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  const { golden, values } = await reviewScope(ctx, item);
  const departments = await ensureDepartments(ctx, []);
  let snap: Snapshot | null = null;
  let candidateName: string | null = null;
  if (item.candidate_employee_id) {
    snap = await snapshot(ctx, item.candidate_employee_id);
    candidateName =
      typeof snap.employee.full_name === "string"
        ? snap.employee.full_name
        : null;
    // Masked identifiers are read through masked_identifiers(), which writes access_log rows.
    const masked = await ctx.supabase.rpc("masked_identifiers", {
      target: item.candidate_employee_id,
    });
    fromDb(masked.error, "Masked identifiers");
  }
  const fields = CANONICAL_FIELDS.filter(
    (f) =>
      WRITABLE_FIELDS.has(f) &&
      (values[f] !== undefined ||
        (snap && existingValue(snap, f, departments) !== null)),
  );
  const rows: ReviewFieldRow[] = fields.map((field) => {
    const incoming = values[field];
    const existing = snap ? existingValue(snap, field, departments) : null;
    const prov = snap?.provenance.find((p) => p.field_name === field);
    const gp = golden.provenance[field];
    return {
      field,
      existing: snap
        ? {
            value: existingDisplay(field, existing),
            source:
              sourceLabel(prov?.source_ref) ??
              (existing !== null ? "Existing record" : null),
            verifiedAt: prov?.verified_at ?? null,
          }
        : null,
      incoming: {
        value: incoming ? displayValue(field, incoming) : null,
        fileName: gp?.fileName ?? null,
        rowNumber: gp?.rowNumber ?? null,
      },
      conflict: !!(
        incoming &&
        existing !== null &&
        !sameValue(existing, incoming)
      ),
    };
  });
  return {
    id: item.id,
    batchId: item.batch_id,
    status: item.status,
    resolution: item.resolution,
    score: item.score,
    candidateEmployeeId: item.candidate_employee_id,
    candidateName,
    personName: typeof values.full_name === "string" ? values.full_name : null,
    rows,
  };
}

export const ResolveSchema = z.object({
  resolution: z.enum(["linked", "created", "discarded"]),
  fieldChoices: z
    .partialRecord(CanonicalFieldSchema, z.enum(["existing", "incoming"]))
    .optional(),
});
export type ResolveInput = z.infer<typeof ResolveSchema>;

export async function resolveReview(
  ctx: IngestContext,
  itemId: string,
  input: ResolveInput,
) {
  const { resolution, fieldChoices = {} } = ResolveSchema.parse(input);
  const item = await loadItem(ctx, itemId);
  if (item.status !== "open")
    throw conflict("This review item is already resolved.");
  const { scope, golden, values } = await reviewScope(ctx, item);
  const rowIds = scope.map((r) => r.id);
  const resolve = {
    resolve_item_id: item.id,
    resolution,
    batch_id: item.batch_id,
  };
  let employeeId: string | null = null;

  if (resolution === "discarded") {
    await apply(ctx, {
      kind: "discard",
      ...resolve,
      rows: rowIds.map((id) => ({ id, status: "discarded" })),
    });
  } else {
    const departments = await ensureDepartments(
      ctx,
      typeof values.department === "string" ? [values.department] : [],
    );
    const managers = new Map<string, string>();
    if (resolution === "linked") {
      if (!item.candidate_employee_id)
        throw invalid("This row has no candidate employee to link to.");
      employeeId = item.candidate_employee_id;
      const snap = await snapshot(ctx, employeeId);
      const payload = linkPayload(snap, values, golden, departments, {
        kind: "manual",
        choices: fieldChoices,
      });
      await apply(ctx, {
        kind: "link",
        ...resolve,
        employee_id: employeeId,
        employee: payload.employee,
        sensitive: payload.sensitive,
        provenance: payload.provenance,
        rows: rowIds.map((id) => ({
          id,
          status: "linked",
          matched_employee_id: employeeId,
          match_score: item.score,
        })),
        merge_row_id: item.row_id,
      });
      if (typeof values.manager_email === "string" && !snap.employee.manager_id)
        managers.set(employeeId, values.manager_email);
    } else {
      if (typeof values.full_name !== "string")
        throw invalid("A new employee needs a name.");
      const code =
        typeof values.employee_code === "string" ? values.employee_code : null;
      if (code) {
        const clash = await ctx.supabase
          .from("employees")
          .select("id")
          .eq("org_id", ctx.orgId)
          .eq("employee_code", code)
          .limit(1);
        fromDb(clash.error, "Code lookup");
        if (clash.data?.length) delete values.employee_code;
      }
      employeeId = randomUUID();
      await apply(ctx, {
        kind: "create",
        ...resolve,
        employee_id: employeeId,
        ...createPayload(values, golden, departments),
        rows: rowIds.map((id, j) => ({
          id,
          status: j === 0 ? "created" : "linked",
          matched_employee_id: employeeId,
        })),
        merge_row_id: item.row_id,
      });
      if (typeof values.manager_email === "string")
        managers.set(employeeId, values.manager_email);
    }
    await assignManagers(ctx, managers);
  }
  const stats = await refreshStats(ctx, item.batch_id);
  return { itemId: item.id, resolution, employeeId, stats };
}

// ---------- merges ----------

const MergeSchema = z.object({
  id: z.string(),
  employee_id: z.string(),
  row_id: z.string().nullable(),
  action: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  created_at: z.string(),
  actor_id: z.string().nullable(),
});

export async function undoMerge(ctx: IngestContext, mergeId: string) {
  const { data, error } = await ctx.supabase
    .from("merge_log")
    .select("id,employee_id,row_id,action,before,after,created_at,actor_id")
    .eq("org_id", ctx.orgId)
    .eq("id", mergeId)
    .maybeSingle();
  fromDb(error, "Merge");
  if (!data) throw notFound("Merge");
  const merge = MergeSchema.parse(data);
  if (!["auto_link", "link"].includes(merge.action))
    throw conflict("Only merges into an existing employee can be undone.");
  const before = SnapshotSchema.safeParse(merge.before);
  if (!before.success)
    throw conflict("This merge has no previous state to restore.");

  const rowIds =
    z.object({ row_ids: z.array(z.string()) }).safeParse(merge.after).data
      ?.row_ids ?? [];
  const payload = await rowPayload(
    ctx,
    rowIds.length ? rowIds : merge.row_id ? [merge.row_id] : [],
  );
  let conflicts: ConflictEntry[] = [];
  if (payload.length) {
    const files = await batchFiles(ctx, payload[0]?.batch_id as string);
    const sealed = new Map<string, Sealed>();
    const golden = buildGolden(
      payload.map((r) => {
        const t = tokenize(r.normalized);
        for (const [k, v] of t.sealed) sealed.set(k, v);
        const file = files.find((f) => f.id === r.file_id);
        return {
          values: t.values,
          fileName: file?.fileName ?? "",
          rowNumber: r.row_number,
          batchId: r.batch_id,
          kind: file?.kind ?? "sheet",
          recency: file?.recency ?? 0,
        };
      }),
    );
    conflicts = computeConflicts(
      before.data,
      fromTokens(golden.values, sealed),
      golden,
      await ensureDepartments(ctx, []),
    );
  }
  const res = await ctx.supabase.rpc("undo_merge", {
    p_merge: mergeId,
    p_conflicts: conflicts as unknown as Json,
  });
  fromDb(res.error, "Undo");
  if (payload[0]) await refreshStats(ctx, payload[0].batch_id);
  return { mergeId, employeeId: merge.employee_id };
}

export async function getEmployeeHistory(
  ctx: IngestContext,
  employeeId: string,
) {
  const employee = await ctx.supabase
    .from("employees")
    .select("id,full_name")
    .eq("org_id", ctx.orgId)
    .eq("id", employeeId)
    .maybeSingle();
  fromDb(employee.error, "Employee");
  if (!employee.data) throw notFound("Employee");
  const { data, error } = await ctx.supabase
    .from("merge_log")
    .select("id,employee_id,row_id,action,before,after,created_at,actor_id")
    .eq("org_id", ctx.orgId)
    .eq("employee_id", employeeId)
    .order("created_at", { ascending: false });
  fromDb(error, "History");
  const entries = z.array(MergeSchema).parse(data ?? []);
  const actorIds = [
    ...new Set(entries.map((e) => e.actor_id).filter((x): x is string => !!x)),
  ];
  const actors = actorIds.length
    ? await ctx.supabase
        .from("employees")
        .select("id,full_name")
        .in("id", actorIds)
    : { data: [], error: null };
  fromDb(actors.error, "Actors");
  return {
    employee: employee.data,
    entries: entries.map((e, i) => ({
      id: e.id,
      action: e.action,
      createdAt: e.created_at,
      actorName:
        (actors.data ?? []).find((a) => a.id === e.actor_id)?.full_name ?? null,
      // Only the newest entry can be undone, and only if it merged into an existing record.
      undoable: i === 0 && (e.action === "auto_link" || e.action === "link"),
    })),
  };
}
