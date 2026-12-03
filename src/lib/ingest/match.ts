import {
  CANONICAL_FIELDS,
  type Canonical,
  type CanonicalField,
} from "./canonical";
import { nameSimilarity, nameTokens } from "./similarity";

export type MatchRecord = Partial<Canonical>;

export const AUTO_LINK_THRESHOLD = 0.92;
export const REVIEW_THRESHOLD = 0.75;
/** Score ceiling when both records hold a different PAN or a different date of birth. */
export const HARD_CONFLICT_CAP = 0.6;

export const MATCH_WEIGHTS = {
  email: 0.35,
  phone: 0.25,
  pan: 0.35,
  date_of_birth: 0.15,
  full_name: 0.25,
  employee_code: 0.3,
} as const satisfies Partial<Record<CanonicalField, number>>;

type WeightedField = keyof typeof MATCH_WEIGHTS;
const WEIGHTED_FIELDS = Object.keys(MATCH_WEIGHTS) as WeightedField[];

export type Decision = "auto_link" | "review" | "create";

export function decide(score: number): Decision {
  if (score >= AUTO_LINK_THRESHOLD) return "auto_link";
  if (score >= REVIEW_THRESHOLD) return "review";
  return "create";
}

/**
 * Candidate-generation keys. Two records are only scored when they share one.
 * The bank key is the plain digit string that Part B feeds to hashForDuplicate().
 */
export function blockingKeys(record: MatchRecord): string[] {
  const keys: string[] = [];
  if (record.email) keys.push(`email:${record.email}`);
  if (record.phone) keys.push(`phone:${record.phone}`);
  if (record.pan) keys.push(`pan:${record.pan}`);
  if (record.bank_account)
    keys.push(`bank:${record.bank_account.replace(/\D/g, "")}`);
  if (record.date_of_birth && record.full_name) {
    // One key per initial of each full token, so "K. Ramesh" and "Ramesh K" still meet on "r".
    const tokens = nameTokens(record.full_name);
    const full = tokens.filter((t) => Array.from(t).length > 1);
    const initials = new Set(
      (full.length ? full : tokens).map((t) => Array.from(t)[0]),
    );
    for (const initial of initials)
      keys.push(`dob:${record.date_of_birth}|${initial}`);
  }
  return keys;
}

/** One exact match on any of these is enough evidence to auto-link (with the rest of the score). */
export const STRONG_IDENTIFIERS = ["email", "pan", "employee_code"] as const;
/** Without a strong identifier, both of these must match exactly to auto-link. */
export const SUPPORTING_FIELDS = ["phone", "date_of_birth"] as const;
/**
 * Score ceiling when the evidence is too thin to auto-link (ADR-005): e.g. same common name plus one
 * shared phone, bank account or date of birth. Below AUTO_LINK_THRESHOLD, so it goes to review.
 */
export const INSUFFICIENT_EVIDENCE_CAP = 0.9;

export interface PairScore {
  score: number;
  fieldScores: Partial<Record<WeightedField, number>>;
  conflicts: CanonicalField[];
  hardConflict: boolean;
  /** True when no strong identifier matched and fewer than two supporting fields matched. */
  insufficientEvidence: boolean;
}

export function scorePair(a: MatchRecord, b: MatchRecord): PairScore {
  const fieldScores: Partial<Record<WeightedField, number>> = {};
  let weighted = 0;
  let totalWeight = 0;
  for (const field of WEIGHTED_FIELDS) {
    const x = a[field];
    const y = b[field];
    if (!x || !y) continue;
    const s = field === "full_name" ? nameSimilarity(x, y) : x === y ? 1 : 0;
    fieldScores[field] = s;
    weighted += MATCH_WEIGHTS[field] * s;
    totalWeight += MATCH_WEIGHTS[field];
  }
  const conflicts = CANONICAL_FIELDS.filter(
    (f) => a[f] && b[f] && a[f] !== b[f],
  );
  const hardConflict =
    conflicts.includes("pan") || conflicts.includes("date_of_birth");
  const strong = STRONG_IDENTIFIERS.some((f) => fieldScores[f] === 1);
  const supporting = SUPPORTING_FIELDS.filter(
    (f) => fieldScores[f] === 1,
  ).length;
  const insufficientEvidence = !strong && supporting < SUPPORTING_FIELDS.length;
  let score = totalWeight === 0 ? 0 : weighted / totalWeight;
  if (insufficientEvidence) score = Math.min(score, INSUFFICIENT_EVIDENCE_CAP);
  if (hardConflict) score = Math.min(score, HARD_CONFLICT_CAP);
  return {
    score: round3(score),
    fieldScores,
    conflicts,
    hardConflict,
    insufficientEvidence,
  };
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

export interface ReviewPair {
  /** Index of the earlier row (the candidate). */
  a: number;
  /** Index of the later row (the incoming row held for review). */
  b: number;
  score: number;
  conflicts: CanonicalField[];
}

export interface ClusterResult {
  /** Row indices per cluster, each sorted ascending; clusters ordered by first row. */
  clusters: number[][];
  /** Best review-range pair between two different clusters (one per cluster pair). */
  reviewPairs: ReviewPair[];
}

/** Candidate pairs (i < j) that share at least one blocking key. */
export function candidatePairs(
  rows: readonly MatchRecord[],
): [number, number][] {
  const blocks = new Map<string, number[]>();
  rows.forEach((row, index) => {
    for (const key of blockingKeys(row))
      blocks.set(key, [...(blocks.get(key) ?? []), index]);
  });
  const seen = new Set<string>();
  const pairs: [number, number][] = [];
  for (const members of blocks.values()) {
    for (let x = 0; x < members.length; x++) {
      for (let y = x + 1; y < members.length; y++) {
        const i = members[x] as number;
        const j = members[y] as number;
        const id = `${i}:${j}`;
        if (seen.has(id)) continue;
        seen.add(id);
        pairs.push([i, j]);
      }
    }
  }
  return pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}

/** In-batch entity resolution: union-find over blocked pairs scoring >= AUTO_LINK_THRESHOLD. */
export function clusterBatch(rows: readonly MatchRecord[]): ClusterResult {
  const parent = rows.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  const scored = candidatePairs(rows).map(([i, j]) => ({
    i,
    j,
    ...scorePair(rows[i] as MatchRecord, rows[j] as MatchRecord),
  }));
  for (const pair of scored) {
    if (decide(pair.score) !== "auto_link") continue;
    const ri = find(pair.i);
    const rj = find(pair.j);
    if (ri !== rj) parent[Math.max(ri, rj)] = Math.min(ri, rj);
  }

  const groups = new Map<number, number[]>();
  rows.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });
  const clusters = [...groups.values()].sort(
    (x, y) => (x[0] as number) - (y[0] as number),
  );

  const bestByClusterPair = new Map<string, ReviewPair>();
  for (const pair of scored) {
    if (decide(pair.score) !== "review") continue;
    const ri = find(pair.i);
    const rj = find(pair.j);
    if (ri === rj) continue;
    const id = `${Math.min(ri, rj)}:${Math.max(ri, rj)}`;
    const existing = bestByClusterPair.get(id);
    if (!existing || pair.score > existing.score)
      bestByClusterPair.set(id, {
        a: pair.i,
        b: pair.j,
        score: pair.score,
        conflicts: pair.conflicts,
      });
  }
  return { clusters, reviewPairs: [...bestByClusterPair.values()] };
}

export { jaroWinkler, nameSimilarity } from "./similarity";
