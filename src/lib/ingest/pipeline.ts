import { SENSITIVE_FIELDS, type CanonicalField } from "./canonical";
import {
  buildGolden,
  type GoldenRecord,
  type SourceKind,
  type SourceRow,
} from "./golden";
import { ruleMap, type ColumnMapping } from "./mapping";
import { clusterBatch, type ReviewPair } from "./match";
import { normalizeRow, type FieldIssue } from "./normalize";
import { parseSheet } from "./parse";

/** Fields where a disagreement inside one cluster must go to a human, not be auto-picked. */
export const REVIEW_ON_CONFLICT: ReadonlySet<CanonicalField> =
  new Set<CanonicalField>([...SENSITIVE_FIELDS, "ifsc"]);

export interface PipelineFile {
  fileName: string;
  buffer: Uint8Array;
  /** Defaults to the file's position in the batch (later = more recent). */
  recency?: number;
  /** Confirmed mapping; defaults to ruleMap(headers). */
  mapping?: ColumnMapping;
}

export interface PipelineRow extends SourceRow {
  errors: FieldIssue[];
  warnings: FieldIssue[];
}

export type ReviewItem =
  | {
      kind: "match";
      candidate: PipelineRow;
      incoming: PipelineRow;
      score: number;
      conflicts: CanonicalField[];
    }
  | { kind: "field_conflict"; clusterIndex: number; fields: CanonicalField[] };

export interface PipelineResult {
  rows: PipelineRow[];
  clusters: PipelineRow[][];
  /** One golden record per cluster that is not held for review. */
  golden: GoldenRecord[];
  reviewItems: ReviewItem[];
  stats: {
    rows_read: number;
    created: number;
    auto_linked: number;
    in_review: number;
    errors: number;
  };
}

/** Pure in-memory dry run of a sheet batch: parse → map → normalize → cluster → golden. No database. */
export function runSheetPipeline(
  files: readonly PipelineFile[],
  batchId: string,
): PipelineResult {
  const rows: PipelineRow[] = [];
  files.forEach((file, fileIndex) => {
    const sheet = parseSheet(file.buffer, file.fileName);
    const mapping = file.mapping ?? ruleMap(sheet.headers);
    sheet.rows.forEach((raw, i) => {
      const { values, errors, warnings } = normalizeRow(raw, mapping);
      rows.push({
        values,
        errors,
        warnings,
        fileName: file.fileName,
        rowNumber: sheet.rowNumbers[i] as number,
        batchId,
        kind: "sheet" satisfies SourceKind,
        recency: file.recency ?? fileIndex,
      });
    });
  });
  return summarize(rows);
}

export function summarize(rows: PipelineRow[]): PipelineResult {
  const { clusters, reviewPairs } = clusterBatch(rows.map((r) => r.values));
  const clusterOf = new Map<number, number>();
  clusters.forEach((members, c) => members.forEach((i) => clusterOf.set(i, c)));

  // The later cluster of a review pair is held until a human decides.
  const held = new Set<number>(
    reviewPairs.map((p: ReviewPair) => clusterOf.get(p.b) as number),
  );
  const reviewItems: ReviewItem[] = reviewPairs.map((p) => ({
    kind: "match",
    candidate: rows[p.a] as PipelineRow,
    incoming: rows[p.b] as PipelineRow,
    score: p.score,
    conflicts: p.conflicts,
  }));

  const golden: GoldenRecord[] = [];
  let autoLinked = 0;
  clusters.forEach((members, c) => {
    if (held.has(c)) return;
    const record = buildGolden(members.map((i) => rows[i] as PipelineRow));
    golden.push(record);
    autoLinked += members.length - 1;
    const fields = record.conflicts
      .filter((x) => REVIEW_ON_CONFLICT.has(x.field) || x.needsReview)
      .map((x) => x.field);
    if (fields.length > 0)
      reviewItems.push({ kind: "field_conflict", clusterIndex: c, fields });
  });

  return {
    rows,
    clusters: clusters.map((members) =>
      members.map((i) => rows[i] as PipelineRow),
    ),
    golden,
    reviewItems,
    stats: {
      rows_read: rows.length,
      created: golden.length,
      auto_linked: autoLinked,
      in_review: reviewItems.length,
      errors: rows.filter((r) => r.errors.length > 0).length,
    },
  };
}
