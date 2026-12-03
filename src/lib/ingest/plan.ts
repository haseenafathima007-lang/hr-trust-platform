import type { Canonical, CanonicalField } from "./canonical";
import {
  buildGolden,
  type GoldenRecord,
  type SourceKind,
  type SourceRow,
} from "./golden";
import {
  REVIEW_THRESHOLD,
  blockingKeys,
  clusterBatch,
  decide,
  scorePair,
  type MatchRecord,
} from "./match";
import type { FieldIssue } from "./normalize";
import { REVIEW_ON_CONFLICT } from "./pipeline";

/** One normalized import row, with plaintext values held in memory only. */
export interface IngestRow extends SourceRow {
  fileId: string;
  errors: FieldIssue[];
  warnings: FieldIssue[];
}

/** Existing employee as returned by ingest_candidates(): identifiers only as keyed hashes. */
export interface ExistingCandidate {
  id: string;
  employee_code: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  pan_hash: string | null;
  bank_account_hash: string | null;
}

export interface PlanHashers {
  pan(value: string): string;
  bank(value: string): string;
}

export interface Candidate {
  employeeId: string;
  source: "existing" | "batch";
  /** Comparable values: batch candidates hold plaintext golden values; existing ones hold no sensitive values. */
  values: Partial<Canonical>;
}

export interface ConflictRow {
  row: number;
  key: string;
  fields: CanonicalField[];
}

interface PlanBase {
  /** cluster_key stored on import_rows; one review scope per key. */
  key: string;
  /** Indices into the rows array covered by this plan. */
  rows: number[];
}

export type ClusterPlan =
  | (PlanBase & {
      kind: "create";
      employeeId: string;
      golden: GoldenRecord;
      conflictRows: ConflictRow[];
      notes: string[];
    })
  | (PlanBase & {
      kind: "auto_link";
      employeeId: string;
      score: number;
      golden: GoldenRecord;
      conflictRows: ConflictRow[];
      notes: string[];
    })
  | (PlanBase & {
      kind: "review";
      candidate: Candidate | null;
      score: number | null;
      golden: GoldenRecord;
      conflicts: CanonicalField[];
      reason: "match" | "scan" | "field_conflict";
    })
  | (PlanBase & { kind: "error"; reason: "no_values" | "no_name" });

export interface BatchPlan {
  plans: ClusterPlan[];
  /** cluster_key per row index. */
  keys: string[];
}

const hasValues = (row: IngestRow) => Object.keys(row.values).length > 0;

function candidateIndex(candidates: readonly ExistingCandidate[]) {
  const index = new Map<string, ExistingCandidate[]>();
  const add = (key: string, c: ExistingCandidate) =>
    index.set(key, [...(index.get(key) ?? []), c]);
  for (const c of candidates) {
    if (c.email) add(`email:${c.email}`, c);
    if (c.phone) add(`phone:${c.phone}`, c);
    if (c.employee_code) add(`code:${c.employee_code}`, c);
    if (c.pan_hash) add(`panh:${c.pan_hash}`, c);
    if (c.bank_account_hash) add(`bankh:${c.bank_account_hash}`, c);
    const dobKeys = blockingKeys({
      full_name: c.full_name,
      date_of_birth: c.date_of_birth ?? undefined,
    }).filter((k) => k.startsWith("dob:"));
    for (const k of dobKeys) add(k, c);
  }
  return index;
}

function existingRecord(c: ExistingCandidate): MatchRecord {
  return {
    full_name: c.full_name,
    email: c.email ?? undefined,
    phone: c.phone ?? undefined,
    date_of_birth: c.date_of_birth ?? undefined,
    employee_code: c.employee_code ?? undefined,
    pan: c.pan_hash ?? undefined,
  };
}

/** Golden values in the shape used to score against existing employees (PAN as keyed hash). */
function comparable(
  values: Partial<Canonical>,
  hash: PlanHashers,
): MatchRecord {
  const out: MatchRecord = { ...values };
  // Existing employees expose identifiers only as keyed hashes; compare PAN by hash, drop the rest.
  delete out.bank_account;
  delete out.aadhaar;
  delete out.monthly_gross;
  if (values.pan) out.pan = hash.pan(values.pan);
  return out;
}

export interface BestMatch {
  candidate: ExistingCandidate;
  score: number;
  conflicts: CanonicalField[];
}

export function bestExisting(
  values: Partial<Canonical>,
  index: Map<string, ExistingCandidate[]>,
  hash: PlanHashers,
): BestMatch | null {
  const keys = blockingKeys(values).map((k) => {
    if (k.startsWith("pan:")) return `panh:${hash.pan(k.slice(4))}`;
    if (k.startsWith("bank:")) return `bankh:${hash.bank(k.slice(5))}`;
    return k;
  });
  if (values.employee_code) keys.push(`code:${values.employee_code}`);
  const seen = new Set<string>();
  let best: BestMatch | null = null;
  const incoming = comparable(values, hash);
  for (const key of keys) {
    for (const c of index.get(key) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      const { score, conflicts } = scorePair(incoming, existingRecord(c));
      if (!best || score > best.score)
        best = { candidate: c, score, conflicts };
    }
  }
  return best;
}

/** Rows whose value for a review-worthy conflicting field lost to the chosen golden value. */
function conflictRows(
  golden: GoldenRecord,
  members: readonly number[],
  rows: readonly IngestRow[],
  baseKey: string,
): ConflictRow[] {
  const byRow = new Map<number, CanonicalField[]>();
  for (const conflict of golden.conflicts) {
    if (!REVIEW_ON_CONFLICT.has(conflict.field) && !conflict.needsReview)
      continue;
    for (const i of members) {
      const value = rows[i]?.values[conflict.field];
      if (value && value !== conflict.chosen)
        byRow.set(i, [...(byRow.get(i) ?? []), conflict.field]);
    }
  }
  return [...byRow.entries()].map(([row, fields]) => ({
    row,
    fields,
    key: `${baseKey}-r${row}`,
  }));
}

/**
 * Decides what happens to every row in a batch, without touching the database:
 * cluster sheet rows (ING-6), match each cluster against existing employees (ING-5),
 * hold later in-batch near-duplicates and in-cluster sensitive conflicts for review, and
 * send every scanned row to review (ING-3).
 */
export function planBatch(
  rows: readonly IngestRow[],
  existing: readonly ExistingCandidate[],
  hash: PlanHashers,
  newId: () => string,
): BatchPlan {
  const keys: string[] = rows.map((_, i) => `x${i}`);
  const plans: ClusterPlan[] = [];
  const index = candidateIndex(existing);
  const usedCodes = new Set(
    existing.map((c) => c.employee_code).filter((c): c is string => !!c),
  );

  const sheet = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.kind === "sheet" && hasValues(r));
  for (const [i, r] of rows.entries()) {
    if (!hasValues(r))
      plans.push({
        kind: "error",
        key: keys[i] as string,
        rows: [i],
        reason: "no_values",
      });
  }

  const { clusters, reviewPairs } = clusterBatch(
    sheet.map(({ r }) => r.values),
  );
  const toRow = (local: number) => (sheet[local] as { i: number }).i;
  const clusterOfLocal = new Map<number, number>();
  clusters.forEach((members, c) =>
    members.forEach((m) => clusterOfLocal.set(m, c)),
  );

  const heldBy = new Map<number, { candidateCluster: number; score: number }>();
  for (const pair of reviewPairs) {
    const held = clusterOfLocal.get(pair.b) as number;
    const candidateCluster = clusterOfLocal.get(pair.a) as number;
    const current = heldBy.get(held);
    if (!current || pair.score > current.score)
      heldBy.set(held, { candidateCluster, score: pair.score });
  }

  const clusterEmployee = new Map<
    number,
    { employeeId: string; golden: GoldenRecord }
  >();
  const goldenOf = (members: number[]) =>
    buildGolden(members.map((m) => rows[m] as SourceRow));

  clusters.forEach((localMembers, c) => {
    if (heldBy.has(c)) return;
    const members = localMembers.map(toRow);
    const key = `c${c}`;
    for (const m of members) keys[m] = key;
    const golden = goldenOf(members);
    const best = bestExisting(golden.values, index, hash);
    const decision = best ? decide(best.score) : "create";
    const losers = conflictRows(golden, members, rows, key);
    for (const l of losers) keys[l.row] = l.key;
    const kept = members.filter((m) => !losers.some((l) => l.row === m));
    const notes: string[] = [];

    if (decision === "review" && best) {
      for (const m of members) keys[m] = key;
      plans.push({
        kind: "review",
        key,
        rows: members,
        candidate: {
          employeeId: best.candidate.id,
          source: "existing",
          values: existingRecord(best.candidate),
        },
        score: best.score,
        golden,
        conflicts: best.conflicts,
        reason: "match",
      });
      return;
    }

    const code = golden.values.employee_code;
    if (decision === "auto_link" && best) {
      if (
        code &&
        code !== best.candidate.employee_code &&
        usedCodes.has(code)
      ) {
        delete golden.values.employee_code;
        notes.push("employee_code_in_use");
      }
      plans.push({
        kind: "auto_link",
        key,
        rows: kept,
        employeeId: best.candidate.id,
        score: best.score,
        golden,
        conflictRows: losers,
        notes,
      });
      clusterEmployee.set(c, { employeeId: best.candidate.id, golden });
    } else if (!golden.values.full_name) {
      for (const m of members) keys[m] = key;
      plans.push({ kind: "error", key, rows: members, reason: "no_name" });
      return;
    } else {
      if (code && usedCodes.has(code)) {
        delete golden.values.employee_code;
        notes.push("employee_code_in_use");
      }
      if (golden.values.employee_code)
        usedCodes.add(golden.values.employee_code);
      const employeeId = newId();
      plans.push({
        kind: "create",
        key,
        rows: kept,
        employeeId,
        golden,
        conflictRows: losers,
        notes,
      });
      clusterEmployee.set(c, { employeeId, golden });
    }
    for (const loser of losers) {
      const target = clusterEmployee.get(c) as {
        employeeId: string;
        golden: GoldenRecord;
      };
      plans.push({
        kind: "review",
        key: loser.key,
        rows: [loser.row],
        candidate: {
          employeeId: target.employeeId,
          source: "batch",
          values: target.golden.values,
        },
        score: null,
        golden: goldenOf([loser.row]),
        conflicts: loser.fields,
        reason: "field_conflict",
      });
    }
  });

  for (const [c, held] of heldBy) {
    const members = (clusters[c] as number[]).map(toRow);
    const key = `c${c}`;
    for (const m of members) keys[m] = key;
    const golden = goldenOf(members);
    const target = clusterEmployee.get(held.candidateCluster);
    plans.push({
      kind: "review",
      key,
      rows: members,
      candidate: target
        ? {
            employeeId: target.employeeId,
            source: "batch",
            values: target.golden.values,
          }
        : null,
      score: held.score,
      golden,
      conflicts: target
        ? scorePair(golden.values, target.golden.values).conflicts
        : [],
      reason: "match",
    });
  }

  // Scanned rows always go to review, with the best candidate (existing or created in this batch).
  const batchEmployees = [...clusterEmployee.values()];
  for (const [i, r] of rows.entries()) {
    if (r.kind !== "scan" || !hasValues(r)) continue;
    const golden = goldenOf([i]);
    let candidate: Candidate | null = null;
    let score: number | null = null;
    let conflicts: CanonicalField[] = [];
    const best = bestExisting(golden.values, index, hash);
    if (best && best.score >= REVIEW_THRESHOLD) {
      candidate = {
        employeeId: best.candidate.id,
        source: "existing",
        values: existingRecord(best.candidate),
      };
      score = best.score;
      conflicts = best.conflicts;
    }
    for (const e of batchEmployees) {
      const pair = scorePair(golden.values, e.golden.values);
      const shared = blockingKeys(golden.values).some((k) =>
        blockingKeys(e.golden.values).includes(k),
      );
      if (
        shared &&
        pair.score >= REVIEW_THRESHOLD &&
        pair.score > (score ?? 0)
      ) {
        candidate = {
          employeeId: e.employeeId,
          source: "batch",
          values: e.golden.values,
        };
        score = pair.score;
        conflicts = pair.conflicts;
      }
    }
    keys[i] = `s${i}`;
    plans.push({
      kind: "review",
      key: keys[i] as string,
      rows: [i],
      candidate,
      score,
      golden,
      conflicts,
      reason: "scan",
    });
  }

  return { plans, keys };
}

export type { SourceKind };
