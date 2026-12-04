import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { guardSubjectAccess } from "@/lib/auth/guard";
import { fieldGroup } from "@/lib/auth/permissions";
import type { Role } from "@/lib/auth/session";
import type { Database } from "@/lib/db/types";
import { publicEnv } from "@/lib/env";
import {
  CHANGE_REQUEST_FIELDS,
  fieldFreshness,
  freshnessBand,
  isTrackedField,
  maskIdentifier,
  orgScore,
  recordScore,
  type FreshnessBand,
  type TrackedField,
} from "@/lib/freshness";
import { verifyChangeRequestValue } from "@/lib/crypto/change-requests";
import { AppError } from "@/lib/http";
import type { CanonicalField } from "@/lib/ingest/canonical";
import { FIELD_LABELS } from "@/lib/ingest/labels";
import { normalizeField, normalizeName } from "@/lib/ingest/normalize";
import { isSealed, sealField } from "@/lib/ingest/seal";
import { notifyEmployee, notifyRoles } from "@/lib/notify/recipients";

type Client = SupabaseClient<Database>;

export interface EmployeeContext {
  supabase: Client;
  orgId: string;
  employeeId: string;
  role: Role;
}

const STAFF: readonly Role[] = ["hr", "admin"];
const isStaff = (ctx: EmployeeContext) => STAFF.includes(ctx.role);

function fromDb(error: PostgrestError | null, what: string): void {
  if (!error) return;
  if (error.code === "42501")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  if (error.code === "P0002")
    throw new AppError("NOT_FOUND", `${what} not found`, 404);
  if (error.code === "55000")
    throw new AppError("CONFLICT", error.message, 409);
  if (error.code === "22023" || error.code === "23514")
    throw new AppError("VALIDATION_FAILED", `${what}: invalid value`, 422);
  throw new AppError("INTERNAL", `${what} failed`, 500);
}

// ---------- freshness ----------

interface FreshnessRow {
  employee_id: string;
  full_name: string;
  status: string;
  field_name: string;
  verified_at: string | null;
}

async function freshnessRows(
  ctx: EmployeeContext,
  ids: string[] | null,
): Promise<FreshnessRow[]> {
  const { data, error } = await ctx.supabase.rpc("employee_freshness_inputs", {
    p_ids: ids as string[],
  });
  fromDb(error, "Freshness");
  return (data ?? []) as FreshnessRow[];
}

function scoresByEmployee(rows: FreshnessRow[], now: Date) {
  const grouped = new Map<
    string,
    {
      name: string;
      status: string;
      fields: { field: string; verifiedAt: string | null }[];
    }
  >();
  for (const r of rows) {
    const g = grouped.get(r.employee_id) ?? {
      name: r.full_name,
      status: r.status,
      fields: [],
    };
    g.fields.push({ field: r.field_name, verifiedAt: r.verified_at });
    grouped.set(r.employee_id, g);
  }
  return new Map(
    [...grouped].map(([id, g]) => [
      id,
      { ...g, score: recordScore(g.fields, now) },
    ]),
  );
}

export interface FreshnessSummary {
  orgScore: number;
  distribution: Record<FreshnessBand, number>;
  stalest: {
    employeeId: string;
    name: string;
    score: number;
    band: FreshnessBand;
  }[];
}

/** FRS-6: org score (mean of active records), band counts and the stalest records. */
export async function getFreshnessSummary(
  ctx: EmployeeContext,
  limit = 10,
  now = new Date(),
): Promise<FreshnessSummary> {
  if (!isStaff(ctx)) throw new AppError("FORBIDDEN", "Access denied", 403);
  const scores = scoresByEmployee(await freshnessRows(ctx, null), now);
  const active = [...scores].filter(([, s]) => s.status === "active");
  const distribution: Record<FreshnessBand, number> = {
    fresh: 0,
    ageing: 0,
    stale: 0,
  };
  for (const [, s] of active) distribution[freshnessBand(s.score)]++;
  return {
    orgScore: orgScore(
      active.map(([, s]) => ({ status: s.status, score: s.score })),
    ),
    distribution,
    stalest: active
      .sort(
        (a, b) => a[1].score - b[1].score || a[1].name.localeCompare(b[1].name),
      )
      .slice(0, limit)
      .map(([employeeId, s]) => ({
        employeeId,
        name: s.name,
        score: s.score,
        band: freshnessBand(s.score),
      })),
  };
}

// ---------- list ----------

export const ListQuerySchema = z.object({
  query: z.string().trim().max(100).optional(),
  department: z.uuid().optional(),
  status: z.enum(["active", "exited"]).optional(),
});

export async function listEmployees(
  ctx: EmployeeContext,
  input: z.input<typeof ListQuerySchema> = {},
) {
  if (ctx.role === "employee")
    throw new AppError("FORBIDDEN", "Access denied", 403);
  const q = ListQuerySchema.parse(input);
  let query = ctx.supabase
    .from("employees")
    .select(
      "id,employee_code,full_name,department_id,designation,location,status",
    )
    .eq("org_id", ctx.orgId)
    .order("full_name")
    .limit(500);
  // Only letters, digits and a few separators reach the filter expression.
  const term = q.query?.replace(/[^\p{L}\p{N} .@_-]/gu, "").trim();
  if (term)
    query = query.or(`full_name.ilike.%${term}%,employee_code.ilike.%${term}%`);
  if (q.department) query = query.eq("department_id", q.department);
  if (q.status) query = query.eq("status", q.status);
  const { data, error } = await query;
  fromDb(error, "Employee list");
  const rows = data ?? [];
  const departments = await ctx.supabase
    .from("departments")
    .select("id,name")
    .eq("org_id", ctx.orgId)
    .order("name");
  fromDb(departments.error, "Departments");
  const scores = scoresByEmployee(
    await freshnessRows(ctx, rows.length ? rows.map((r) => r.id) : []),
    new Date(),
  );
  return {
    departments: departments.data ?? [],
    employees: rows.map((r) => {
      const score = scores.get(r.id)?.score ?? 0;
      return {
        id: r.id,
        employeeCode: r.employee_code,
        fullName: r.full_name,
        department:
          (departments.data ?? []).find((d) => d.id === r.department_id)
            ?.name ?? null,
        designation: r.designation,
        location: r.location,
        status: r.status,
        score,
        band: freshnessBand(score),
      };
    }),
  };
}

// ---------- profile ----------

export const SELF_EDITABLE = [
  "phone",
  "email",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;
export const HR_EDITABLE = [
  "full_name",
  "email",
  "phone",
  "date_of_birth",
  "gender",
  "designation",
  "location",
  "date_of_joining",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;
export const REVEALABLE = ["pan", "aadhaar", "bank_account"] as const;

export interface ProfileField {
  field: string;
  label: string;
  value: string | null;
  masked: boolean;
  source: {
    kind: string;
    label: string;
    fileName?: string;
    rowNumber?: number;
  } | null;
  verifiedAt: string | null;
  freshness: number | null;
  editable: boolean;
  revealable: boolean;
  /** Shown to roles without reveal rights; trying is refused and logged (managers and salary). */
  attemptable?: boolean;
  changeRequestable: boolean;
  pendingChange: boolean;
}

export interface Profile {
  id: string;
  fullName: string;
  employeeCode: string | null;
  status: string;
  isSelf: boolean;
  score: number;
  band: FreshnessBand;
  sections: { title: string; fields: ProfileField[] }[];
}

const SOURCE_LABELS: Record<string, string> = {
  import_sheet: "Imported",
  import_ocr: "From a scanned form",
  self_service: "Updated by the employee",
  nudge: "Confirmed by the employee",
  hr_edit: "Entered by HR",
  system: "System",
};

const LABELS: Record<string, string> = { ...FIELD_LABELS, manager: "Manager" };

function sourceOf(
  row: { source: string; source_ref: unknown } | undefined,
): ProfileField["source"] {
  if (!row) return null;
  const ref = z
    .object({ file_name: z.string(), row_number: z.number() })
    .safeParse(row.source_ref);
  if (
    ref.success &&
    (row.source === "import_sheet" || row.source === "import_ocr")
  )
    return {
      kind: row.source,
      label: `From ${ref.data.file_name} row ${ref.data.row_number}`,
      fileName: ref.data.file_name,
      rowNumber: ref.data.row_number,
    };
  const cr = z
    .object({ change_request_id: z.string() })
    .safeParse(row.source_ref);
  if (cr.success) return { kind: row.source, label: "Approved change request" };
  return { kind: row.source, label: SOURCE_LABELS[row.source] ?? row.source };
}

/**
 * Profile with the fields the caller may see (SECURITY_MODEL §3). Sensitive identifiers come back
 * masked only; viewing them as someone other than the subject writes one access_log row.
 * 404 (not 403) when RLS hides the employee.
 */
export async function getProfile(
  ctx: EmployeeContext,
  id: string,
  now = new Date(),
): Promise<Profile> {
  const employeeId = z.uuid().parse(id);
  // PRV-3: someone who may not see this record gets 404 (never confirming it exists) and a
  // 'denied' row on the subject's access log.
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: employeeId,
    field: "profile",
    need: "view",
    hideExistence: true,
  });
  const { data: e, error } = await ctx.supabase
    .from("employees")
    .select(
      "id,employee_code,full_name,department_id,designation,location,manager_id,date_of_joining,date_of_exit,status",
    )
    .eq("org_id", ctx.orgId)
    .eq("id", employeeId)
    .maybeSingle();
  fromDb(error, "Employee");
  if (!e) throw new AppError("NOT_FOUND", "Employee not found", 404);

  const isSelf = employeeId === ctx.employeeId;
  const staff = isStaff(ctx);
  const seesPrivate = isSelf || staff;
  const seesMasked = isSelf || staff || ctx.role === "payroll";

  const [
    privateDetails,
    masked,
    provenance,
    freshness,
    department,
    manager,
    pending,
  ] = await Promise.all([
    // Contact and private details (0019). Writes the one access_log 'profile' row for any viewer
    // who is not the subject; private fields come back only to self, hr and admin.
    ctx.supabase.rpc("profile_details", { target: employeeId }),
    // Masked identifiers, only for roles that may see them (logged as '*masked*').
    seesMasked
      ? ctx.supabase.rpc("profile_masked", { target: employeeId })
      : null,
    seesPrivate
      ? ctx.supabase
          .from("field_provenance")
          .select("field_name,source,source_ref,verified_at")
          .eq("employee_id", employeeId)
      : null,
    freshnessRows(ctx, [employeeId]),
    e.department_id
      ? ctx.supabase
          .from("departments")
          .select("name")
          .eq("id", e.department_id)
          .maybeSingle()
      : null,
    e.manager_id
      ? ctx.supabase
          .from("employees")
          .select("full_name")
          .eq("id", e.manager_id)
          .maybeSingle()
      : null,
    seesPrivate
      ? ctx.supabase
          .from("change_requests")
          .select("field_name")
          .eq("employee_id", employeeId)
          .eq("status", "pending")
      : null,
  ]);
  for (const r of [
    privateDetails,
    masked,
    provenance,
    department,
    manager,
    pending,
  ])
    if (r) fromDb(r.error, "Profile");

  const priv = privateDetails?.data?.[0] ?? null;
  const mask = masked?.data?.[0] ?? null;
  const prov = new Map((provenance?.data ?? []).map((p) => [p.field_name, p]));
  const verified = new Map(freshness.map((f) => [f.field_name, f.verified_at]));
  const pendingFields = new Set((pending?.data ?? []).map((p) => p.field_name));

  const make = (
    field: string,
    value: string | null,
    opts: { masked?: boolean } = {},
  ): ProfileField => {
    const tracked = isTrackedField(field) ? (field as TrackedField) : null;
    const hasValue = value !== null && value !== "";
    const verifiedAt = verified.get(field) ?? null;
    return {
      field,
      label: LABELS[field] ?? field,
      value: hasValue ? value : null,
      masked: !!opts.masked,
      source: sourceOf(prov.get(field)),
      verifiedAt,
      freshness:
        tracked && hasValue ? fieldFreshness(verifiedAt, now, tracked) : null,
      editable:
        (isSelf &&
          !staff &&
          (SELF_EDITABLE as readonly string[]).includes(field)) ||
        (staff && (HR_EDITABLE as readonly string[]).includes(field)),
      revealable:
        hasValue &&
        !isSelf &&
        (staff || ctx.role === "payroll") &&
        (REVEALABLE as readonly string[]).includes(field),
      changeRequestable:
        isSelf && CHANGE_REQUEST_FIELDS.includes(field as TrackedField),
      pendingChange: pendingFields.has(field),
    };
  };

  const work = [
    make("employee_code", e.employee_code),
    make("full_name", e.full_name),
    make("department", department?.data?.name ?? null),
    make("designation", e.designation),
    make("location", e.location),
    make("manager", manager?.data?.full_name ?? null),
    make("date_of_joining", e.date_of_joining),
    ...(e.date_of_exit ? [make("date_of_exit", e.date_of_exit)] : []),
  ];
  const contact = [
    make("email", priv?.email ?? null),
    make("phone", priv?.phone ?? null),
    ...(seesPrivate
      ? [
          make("address", priv?.address ?? null),
          make("emergency_contact_name", priv?.emergency_contact_name ?? null),
          make(
            "emergency_contact_phone",
            priv?.emergency_contact_phone ?? null,
          ),
        ]
      : []),
  ];
  const identity = [
    ...(seesPrivate
      ? [
          make("date_of_birth", priv?.date_of_birth ?? null),
          make("gender", priv?.gender ?? null),
        ]
      : []),
    ...(seesMasked
      ? [
          make("pan", maskIdentifier(mask?.pan_last4), { masked: true }),
          make("aadhaar", maskIdentifier(mask?.aadhaar_last4), {
            masked: true,
          }),
          make("bank_account", maskIdentifier(mask?.bank_account_last4), {
            masked: true,
          }),
          make("ifsc", mask?.ifsc ?? null),
        ]
      : []),
  ];
  // Salary (SECURITY_MODEL §3: M RV for hr, admin and payroll; nothing for the employee or manager).
  const salary: ProfileField[] = [];
  // A manager sees that salary exists but not the value; trying to view it is refused and logged
  // (demo step 2:20). The database refuses it either way.
  if (ctx.role === "manager" && !isSelf)
    salary.push({
      field: "gross",
      label: "Monthly gross (payroll input)",
      value: "Not available to your role",
      masked: true,
      source: null,
      verifiedAt: null,
      freshness: null,
      editable: false,
      revealable: false,
      attemptable: true,
      changeRequestable: false,
      pendingChange: false,
    });
  if (staff || ctx.role === "payroll") {
    const latest = await ctx.supabase
      .from("salary_records")
      .select("effective_from,approved_by")
      .eq("employee_id", employeeId)
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle();
    fromDb(latest.error, "Salary");
    const base = {
      masked: false,
      source: null,
      verifiedAt: null,
      freshness: null,
      editable: false,
      changeRequestable: false,
      pendingChange: false,
    };
    salary.push(
      {
        ...base,
        field: "gross",
        label: "Monthly gross (payroll input)",
        value: latest.data ? "Hidden (salary)" : null,
        masked: true,
        revealable: !!latest.data,
      },
      {
        ...base,
        field: "salary_change",
        label: "Latest salary record",
        value: latest.data
          ? `Effective ${latest.data.effective_from} · ${latest.data.approved_by ? "approved" : "NOT approved"}`
          : null,
        revealable: false,
      },
    );
  }
  const score = recordScore(
    freshness.map((f) => ({ field: f.field_name, verifiedAt: f.verified_at })),
    now,
  );
  return {
    id: e.id,
    fullName: e.full_name,
    employeeCode: e.employee_code,
    status: e.status,
    isSelf,
    score,
    band: freshnessBand(score),
    sections: [
      { title: "Work", fields: work },
      { title: "Contact", fields: contact },
      ...(identity.length
        ? [{ title: "Identity and Bank", fields: identity }]
        : []),
      ...(salary.length ? [{ title: "Salary", fields: salary }] : []),
    ],
  };
}

// ---------- edits ----------

const ChangesSchema = z.record(
  z.string(),
  z.string().trim().max(500).nullable(),
);

function normalizeEdit(field: string, value: string | null): string | null {
  if (value === null || value === "") return null;
  if (field === "full_name" || field === "emergency_contact_name")
    return normalizeName(value);
  if (
    field === "gender" ||
    field === "designation" ||
    field === "location" ||
    field === "address"
  )
    return value.replace(/\s+/g, " ").trim();
  const r = normalizeField(field as CanonicalField, value);
  if (!r.ok)
    throw new AppError(
      "VALIDATION_FAILED",
      `${LABELS[field] ?? field}: ${r.message}`,
      422,
    );
  return r.value;
}

/** PATCH /api/employees/:id. Employees edit their own contact fields; HR/admin edit any non-sensitive field. */
export async function updateEmployee(
  ctx: EmployeeContext,
  id: string,
  input: unknown,
) {
  const employeeId = z.uuid().parse(id);
  const changes = ChangesSchema.parse(input);
  const keys = Object.keys(changes);
  if (keys.length === 0)
    throw new AppError("VALIDATION_FAILED", "No changes given.", 422);
  const known: readonly string[] = [...HR_EDITABLE, ...SELF_EDITABLE];
  const unknown = keys.filter((k) => !known.includes(k));
  if (unknown.length)
    throw new AppError(
      "VALIDATION_FAILED",
      `Not editable: ${unknown.join(", ")}`,
      422,
    );
  // PRV-3: writing someone else's record needs W in the matrix; refusals are logged.
  if (employeeId !== ctx.employeeId)
    for (const k of new Map(keys.map((k) => [fieldGroup(k), k])).values())
      await guardSubjectAccess({
        session: ctx,
        subjectEmployeeId: employeeId,
        field: k,
        need: "write",
      });
  const allowed: readonly string[] = isStaff(ctx)
    ? HR_EDITABLE
    : employeeId === ctx.employeeId
      ? SELF_EDITABLE
      : [];
  if (allowed.length === 0)
    throw new AppError("FORBIDDEN", "Access denied", 403);
  const bad = keys.filter((k) => !allowed.includes(k));
  if (bad.length)
    throw new AppError(
      "VALIDATION_FAILED",
      `Not editable: ${bad.join(", ")}`,
      422,
    );
  const normalized = Object.fromEntries(
    keys.map((k) => [k, normalizeEdit(k, changes[k] ?? null)]),
  );
  if ("full_name" in normalized && !normalized.full_name)
    throw new AppError("VALIDATION_FAILED", "Full name is required.", 422);
  const { error } = isStaff(ctx)
    ? await ctx.supabase.rpc("hr_update_employee", {
        p_employee: employeeId,
        p_changes: normalized,
      })
    : await ctx.supabase.rpc("update_own_profile", { changes: normalized });
  fromDb(error, "Profile update");
  return { id: employeeId, updated: keys };
}

// ---------- change requests ----------

export const ChangeRequestSchema = z.object({
  field: z.enum(["pan", "aadhaar", "bank_account", "ifsc"]),
  newValue: z.string().trim().min(1).max(64),
});

/** FRS-5: the employee asks to change a sensitive field; HR must approve before it changes. */
export async function createChangeRequest(
  ctx: EmployeeContext,
  id: string,
  input: unknown,
) {
  const employeeId = z.uuid().parse(id);
  const { field, newValue } = ChangeRequestSchema.parse(input);
  // Only the employee can ask to change their own identifiers ("change via request").
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: employeeId,
    field,
    need: "request",
  });
  const normalized = normalizeField(field, newValue);
  if (!normalized.ok)
    throw new AppError("VALIDATION_FAILED", normalized.message, 422);
  const sealed = sealField(field, normalized.value);
  const { data, error } = await ctx.supabase.rpc("create_change_request", {
    p_employee: employeeId,
    p_field: field,
    p_enc: isSealed(sealed) ? sealed.enc : (null as unknown as string),
    p_last4: isSealed(sealed)
      ? (sealed.last4 as string)
      : normalized.value.slice(-4),
    p_hash: isSealed(sealed) ? sealed.hash : (null as unknown as string),
    p_plain: isSealed(sealed) ? (null as unknown as string) : normalized.value,
    p_via: "self_service",
  });
  fromDb(error, "Change request");
  await notifyRoles(ctx.orgId, ["hr"], {
    subject: "A change request needs your review",
    body: `An employee asked to change their ${FIELD_LABELS[field]}. Review it: ${publicEnv.NEXT_PUBLIC_APP_URL}/change-requests`,
    linkUrl: `${publicEnv.NEXT_PUBLIC_APP_URL}/change-requests`,
  });
  return { id: data as string, field, status: "pending" as const };
}

export async function listChangeRequests(ctx: EmployeeContext) {
  if (!isStaff(ctx)) throw new AppError("FORBIDDEN", "Access denied", 403);
  const { data, error } = await ctx.supabase
    .from("change_requests")
    .select(
      "id,employee_id,field_name,new_value_last4,new_value_plain,status,requested_via,created_at",
    )
    .eq("org_id", ctx.orgId)
    .eq("status", "pending")
    .order("created_at");
  fromDb(error, "Change requests");
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.employee_id))];
  const names = ids.length
    ? await ctx.supabase.from("employees").select("id,full_name").in("id", ids)
    : { data: [], error: null };
  fromDb(names.error, "Employees");
  // Current masked values; each lookup writes one access_log row for the employee.
  const current = new Map<
    string,
    {
      pan_last4: string | null;
      aadhaar_last4: string | null;
      bank_account_last4: string | null;
      ifsc: string | null;
    }
  >();
  for (const eid of ids) {
    const m = await ctx.supabase.rpc("profile_masked", { target: eid });
    fromDb(m.error, "Masked values");
    if (m.data?.[0]) current.set(eid, m.data[0]);
  }
  return rows.map((r) => {
    const cur = current.get(r.employee_id);
    const field = r.field_name as "pan" | "aadhaar" | "bank_account" | "ifsc";
    return {
      id: r.id,
      employeeId: r.employee_id,
      employeeName:
        (names.data ?? []).find((n) => n.id === r.employee_id)?.full_name ?? "",
      field,
      label: FIELD_LABELS[field],
      current:
        field === "ifsc"
          ? (cur?.ifsc ?? null)
          : maskIdentifier(cur?.[`${field}_last4`]),
      requested:
        field === "ifsc"
          ? r.new_value_plain
          : maskIdentifier(r.new_value_last4),
      requestedVia: r.requested_via,
      createdAt: r.created_at,
    };
  });
}

export const DecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
});

export async function decideChangeRequest(
  ctx: EmployeeContext,
  id: string,
  input: unknown,
) {
  const requestId = z.uuid().parse(id);
  const { decision } = DecisionSchema.parse(input);
  await guardSubjectAccess({
    session: ctx,
    subjectEmployeeId: null,
    field: "change_requests",
    need: "write",
  });
  // A forged or corrupted request value is never approved: reject it instead and tell HR.
  const verified =
    decision === "approved"
      ? await verifyChangeRequestValue(ctx.supabase, requestId)
      : true;
  const effective = verified ? decision : "rejected";
  const { data, error } = await ctx.supabase.rpc("decide_change_request", {
    p_id: requestId,
    p_decision: effective,
  });
  fromDb(error, "Change request");
  const row = data?.[0];
  if (row) {
    const label =
      FIELD_LABELS[row.out_field_name as CanonicalField] ?? row.out_field_name;
    await notifyEmployee(ctx.orgId, row.out_employee_id, {
      subject: `Your ${label} change was ${effective}`,
      body:
        effective === "approved"
          ? `HR approved your ${label} change. Your profile now shows the new value.`
          : `HR did not approve your ${label} change. Contact HR if you think this is wrong.`,
      linkUrl: `${publicEnv.NEXT_PUBLIC_APP_URL}/me`,
    });
  }
  if (!verified)
    throw new AppError(
      "VALIDATION_FAILED",
      "The requested value could not be verified, so the request was rejected. Ask the employee to submit it again.",
      422,
    );
  return { id: requestId, decision };
}
