/** Freshness scoring and nudge selection (FRS-1, FRS-2, FRS-3). Pure functions. */

export const TRACKED_FIELDS = [
  "full_name",
  "email",
  "phone",
  "date_of_birth",
  "department",
  "designation",
  "location",
  "date_of_joining",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
  "pan",
  "aadhaar",
  "bank_account",
  "ifsc",
] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];

const DAY_MS = 86_400_000;

/** FRS-1 decay windows in days. */
export const DECAY_DAYS: Record<TrackedField, number> = {
  bank_account: 180,
  ifsc: 180,
  phone: 365,
  email: 365,
  address: 365,
  emergency_contact_name: 365,
  emergency_contact_phone: 365,
  full_name: 730,
  date_of_birth: 730,
  department: 730,
  designation: 730,
  location: 730,
  date_of_joining: 730,
  pan: 730,
  aadhaar: 730,
};

/** FRS-2 weights: payroll-critical fields weigh 3. */
export const WEIGHTS: Record<TrackedField, number> = Object.fromEntries(
  TRACKED_FIELDS.map((f) => [
    f,
    f === "bank_account" || f === "ifsc" || f === "pan" ? 3 : 1,
  ]),
) as Record<TrackedField, number>;

/** Fields an employee can confirm or update from a nudge link. */
export const NUDGEABLE_FIELDS: readonly TrackedField[] = [
  "bank_account",
  "ifsc",
  "pan",
  "aadhaar",
  "phone",
  "email",
  "address",
  "emergency_contact_phone",
  "emergency_contact_name",
];
/** Fields whose updates need HR approval (FRS-5). */
export const CHANGE_REQUEST_FIELDS: readonly TrackedField[] = [
  "pan",
  "aadhaar",
  "bank_account",
  "ifsc",
];

export const NUDGE_COOLDOWN_DAYS = 7;

export const isTrackedField = (f: string): f is TrackedField =>
  (TRACKED_FIELDS as readonly string[]).includes(f);

const toDate = (d: Date | string | null | undefined) =>
  d === null || d === undefined ? null : d instanceof Date ? d : new Date(d);

/** 1.0 inside the window, linear to 0 at 2× the window, 0 beyond or when never verified. */
export function fieldFreshness(
  verifiedAt: Date | string | null | undefined,
  now: Date,
  field: TrackedField,
): number {
  const v = toDate(verifiedAt);
  if (!v || Number.isNaN(v.getTime())) return 0;
  const window = DECAY_DAYS[field];
  const ageDays = (now.getTime() - v.getTime()) / DAY_MS;
  if (ageDays <= window) return 1;
  if (ageDays >= 2 * window) return 0;
  return 1 - (ageDays - window) / window;
}

export interface FieldState {
  field: string;
  verifiedAt: Date | string | null;
}

/** Weighted average of field freshness × 100, rounded. Untracked field names are ignored. */
export function recordScore(fields: readonly FieldState[], now: Date): number {
  let total = 0;
  let weights = 0;
  for (const f of fields) {
    if (!isTrackedField(f.field)) continue;
    total += WEIGHTS[f.field] * fieldFreshness(f.verifiedAt, now, f.field);
    weights += WEIGHTS[f.field];
  }
  return weights === 0 ? 0 : Math.round((total / weights) * 100);
}

export interface RecordScore {
  status: string;
  score: number;
}

/** Mean of active employees' record scores, rounded (0 when there are none). */
export function orgScore(records: readonly RecordScore[]): number {
  const active = records.filter((r) => r.status === "active");
  if (active.length === 0) return 0;
  return Math.round(active.reduce((n, r) => n + r.score, 0) / active.length);
}

export type FreshnessBand = "fresh" | "ageing" | "stale";
export function freshnessBand(score: number): FreshnessBand {
  if (score >= 80) return "fresh";
  if (score >= 50) return "ageing";
  return "stale";
}
export const BAND_LABELS: Record<FreshnessBand, string> = {
  fresh: "Fresh",
  ageing: "Ageing",
  stale: "Stale",
};

export interface EmployeeFreshness {
  employeeId: string;
  status: string;
  fields: readonly FieldState[];
}

export interface NudgeChoice {
  employeeId: string;
  field: TrackedField;
  freshness: number;
}

/**
 * At most one nudge per employee: the most payroll-critical stale field (highest weight, then
 * least fresh, then NUDGEABLE_FIELDS order). Skips exited employees and anyone nudged in the
 * last 7 days unless `ignoreCooldown`.
 */
export function selectNudges(
  records: readonly EmployeeFreshness[],
  now: Date,
  lastNudgeByEmployee: ReadonlyMap<string, Date | string>,
  options: { ignoreCooldown?: boolean } = {},
): NudgeChoice[] {
  const out: NudgeChoice[] = [];
  for (const r of records) {
    if (r.status !== "active") continue;
    const last = toDate(lastNudgeByEmployee.get(r.employeeId));
    if (
      !options.ignoreCooldown &&
      last &&
      now.getTime() - last.getTime() < NUDGE_COOLDOWN_DAYS * DAY_MS
    )
      continue;
    const stale = r.fields
      .filter(
        (f): f is FieldState & { field: TrackedField } =>
          isTrackedField(f.field) && NUDGEABLE_FIELDS.includes(f.field),
      )
      .map((f) => ({
        field: f.field,
        freshness: fieldFreshness(f.verifiedAt, now, f.field),
      }))
      .filter((f) => f.freshness < 1)
      .sort(
        (a, b) =>
          WEIGHTS[b.field] - WEIGHTS[a.field] ||
          a.freshness - b.freshness ||
          NUDGEABLE_FIELDS.indexOf(a.field) - NUDGEABLE_FIELDS.indexOf(b.field),
      );
    const pick = stale[0];
    if (pick)
      out.push({
        employeeId: r.employeeId,
        field: pick.field,
        freshness: pick.freshness,
      });
  }
  return out;
}
