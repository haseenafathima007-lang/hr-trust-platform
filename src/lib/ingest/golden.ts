import {
  CANONICAL_FIELDS,
  type Canonical,
  type CanonicalField,
} from "./canonical";

export type SourceKind = "sheet" | "scan";
export type Confidence = "high" | "medium" | "low";

export interface SourceRow {
  values: Partial<Canonical>;
  fileName: string;
  rowNumber: number;
  batchId: string;
  kind: SourceKind;
  /** Higher = more recent file (e.g. file timestamp in ms, or upload order). */
  recency: number;
}

export interface Provenance {
  fileName: string;
  rowNumber: number;
  batchId: string;
  kind: SourceKind | "existing";
  confidence: Confidence;
}

export interface ExistingRecord {
  values: Partial<Canonical>;
  confidence?: Partial<Record<CanonicalField, Confidence>>;
  provenance?: Partial<
    Record<CanonicalField, Omit<Provenance, "kind" | "confidence">>
  >;
}

export interface GoldenConflict {
  field: CanonicalField;
  chosen: string;
  /** Every distinct value seen, with where it came from. */
  candidates: {
    value: string;
    fileName?: string;
    rowNumber?: number;
    existing?: boolean;
  }[];
  /** True when a lower-trust source (scan) disagreed with the chosen value. */
  needsReview: boolean;
}

export interface GoldenRecord {
  values: Partial<Canonical>;
  provenance: Partial<Record<CanonicalField, Provenance>>;
  conflicts: GoldenConflict[];
}

const confidenceOf = (kind: SourceKind): Confidence =>
  kind === "scan" ? "low" : "high";

/**
 * Picks one value per field for a cluster of rows (and an optional existing employee):
 * existing high-confidence value > most recent sheet file > most frequent value.
 * Scanned rows only fill fields that no sheet row (and no existing value) provides.
 */
export function buildGolden(
  clusterRows: readonly SourceRow[],
  existing?: ExistingRecord,
): GoldenRecord {
  const values: Partial<Canonical> = {};
  const provenance: Partial<Record<CanonicalField, Provenance>> = {};
  const conflicts: GoldenConflict[] = [];

  for (const field of CANONICAL_FIELDS) {
    const incoming = clusterRows
      .map((row, order) => ({ row, order, value: row.values[field] }))
      .filter(
        (c): c is { row: SourceRow; order: number; value: string } => !!c.value,
      );
    const existingValue = existing?.values[field];
    if (!existingValue && incoming.length === 0) continue;

    const sheet = incoming.filter((c) => c.row.kind === "sheet");
    const scan = incoming.filter((c) => c.row.kind === "scan");
    const existingConfidence = existing?.confidence?.[field] ?? "medium";

    let chosen: { value: string; prov?: Provenance };
    if (existingValue && existingConfidence === "high") {
      chosen = { value: existingValue, prov: existingProv(existing, field) };
    } else if (sheet.length > 0) {
      chosen = pick(sheet);
    } else if (existingValue) {
      chosen = { value: existingValue, prov: existingProv(existing, field) };
    } else {
      chosen = pick(scan);
    }

    values[field] = chosen.value;
    if (chosen.prov) provenance[field] = chosen.prov;

    const candidates = new Map<string, GoldenConflict["candidates"][number]>();
    if (existingValue)
      candidates.set(existingValue, { value: existingValue, existing: true });
    for (const c of incoming) {
      if (!candidates.has(c.value))
        candidates.set(c.value, {
          value: c.value,
          fileName: c.row.fileName,
          rowNumber: c.row.rowNumber,
        });
    }
    if (candidates.size > 1) {
      conflicts.push({
        field,
        chosen: chosen.value,
        candidates: [...candidates.values()],
        needsReview: scan.some((c) => c.value !== chosen.value),
      });
    }
  }
  return { values, provenance, conflicts };
}

function existingProv(
  existing: ExistingRecord | undefined,
  field: CanonicalField,
): Provenance | undefined {
  const p = existing?.provenance?.[field];
  if (!p) return undefined;
  return {
    ...p,
    kind: "existing",
    confidence: existing?.confidence?.[field] ?? "medium",
  };
}

function pick(candidates: { row: SourceRow; order: number; value: string }[]) {
  const latest = Math.max(...candidates.map((c) => c.row.recency));
  const recent = candidates.filter((c) => c.row.recency === latest);
  const counts = new Map<string, number>();
  for (const c of candidates)
    counts.set(c.value, (counts.get(c.value) ?? 0) + 1);
  // Within the most recent file: most frequent across the cluster, then earliest row.
  const best = [...recent].sort(
    (x, y) =>
      (counts.get(y.value) ?? 0) - (counts.get(x.value) ?? 0) ||
      x.order - y.order,
  )[0] as (typeof candidates)[number];
  return {
    value: best.value,
    prov: {
      fileName: best.row.fileName,
      rowNumber: best.row.rowNumber,
      batchId: best.row.batchId,
      kind: best.row.kind,
      confidence: confidenceOf(best.row.kind),
    } satisfies Provenance,
  };
}
