## What this changes

<!-- One or two sentences. -->

## Spec IDs

<!-- e.g. ING-5, ING-7. See docs/PRODUCT_SPEC.md -->

## Phase

<!-- e.g. Phase 2: Ingestion and review queue -->

## How I verified it

- [ ] `pnpm verify` passes
- [ ] New logic has unit tests
- [ ] New tables have RLS allow and deny tests
- [ ] Manually checked in the browser (describe below)

<!-- Paste verification prompt report here if this closes a phase. -->

## Security checklist

- [ ] No secrets, real personal data or `.env` values committed
- [ ] No service-role key used in a user request path
- [ ] Sensitive reads write to `access_log`
- [ ] AI output is Zod-validated and never executed

## Docs

- [ ] `docs/DATA_MODEL.md` / `docs/API.md` updated if schema or routes changed
- [ ] `docs/ROADMAP.md` ticked

## Screenshots

<!-- UI changes: before and after, include a 360 px wide phone view. -->
