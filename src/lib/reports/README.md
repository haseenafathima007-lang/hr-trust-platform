# reports

Plain-language reports (RPT-1..RPT-5, ADR-003). The model never writes SQL or sees data.

- `spec.ts`: the query spec (Zod) and `ALLOWED_FIELDS`, which mirrors `report_fields()` in the database.
- `compile.ts`: normalizes a spec into the `run_report(p jsonb)` call and describes it in plain words.
- `sensitive.ts`: server-side sensitive-intent check (English and Hinglish), refuses before the model.
- `parser.ts`: deterministic question parser; the offline mock for `reports.to_spec` and the fallback when model output fails validation twice.
- `presets.ts`, `periods.ts`: 6 to 8 preset specs per role, dated from today in IST.
- `ask.ts`: prompt, refusal logging (`access_log` denied, `report:<category>`), `report_queries`, rate limit.

The SQL is built inside `report_sql()` (migration 0018) from its own allow-list, with every value bound
through the spec parameter, and runs `SECURITY INVOKER` so RLS applies.
