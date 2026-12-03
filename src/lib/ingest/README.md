# ingest

Import parsing, column mapping, normalization and matching. Everything here is a pure function with
no database access (Part B adds `service.ts` for storage and writes).

| Module          | Purpose                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| `canonical.ts`  | Canonical import fields (Zod schema) and `SENSITIVE_FIELDS`                                                     |
| `parse.ts`      | `parseSheet()` for `.xlsx` (SheetJS) and `.csv` (Papa Parse); header-row detection, source row numbers          |
| `ocr.ts`        | `extractFromScan()` (tesseract.js) and the regex `extractKeyValues()` form extractor                            |
| `mapping.ts`    | `SYNONYMS`, `ruleMap()`, `maskSample()`, `aiMap()`, `proposeMapping()`; registers the `ingest.map_columns` mock |
| `normalize.ts`  | `normalizeRow()`: E.164 phones, ISO dates, names, email, PAN/Aadhaar/IFSC/bank validation                       |
| `similarity.ts` | `jaroWinkler()`, `nameSimilarity()` (initials, token order)                                                     |
| `match.ts`      | `blockingKeys()`, `scorePair()`, `clusterBatch()`, `decide()` and thresholds                                    |
| `golden.ts`     | `buildGolden()`: per-field survivorship with provenance and conflicts                                           |
| `pipeline.ts`   | `runSheetPipeline()`: in-memory dry run (parse → map → normalize → cluster → golden)                            |

Privacy rules: only headers and `maskSample()` output reach the model; OCR text never does.
Error messages never contain row values. Do not log row values.

Demo fixtures live in `tests/fixtures/demo/` and are regenerated with `pnpm fixtures:make`.
