# Roadmap

Tick items as they merge. Each phase has its prompts in `prompts/`.

## Phase 0: Repository bootstrap
- [x] Next.js + TypeScript strict + Tailwind app runs
- [x] ESLint, Prettier, Vitest, Playwright configured
- [ ] `pnpm verify` script and CI workflow pass
- [x] `/api/health` returns ok
- [x] Provider interfaces stubbed: `src/lib/ai`, `src/lib/notify`

## Phase 1: Data foundation, auth and access
- [x] Migrations for all tables in `docs/DATA_MODEL.md`
- [x] RLS policies and helper functions
- [x] Crypto module (AES-GCM, HMAC, tokens) with tests
- [x] Hash-chained audit and access log writers with tests
- [x] Supabase Auth login and role-aware layout
- [x] Seed: demo org and 5 demo users
- [x] RLS integration tests per role

## Phase 2: Ingestion and review queue
- [x] Upload and batch creation
- [x] Sheet parsing and OCR
- [x] AI and rule-based column mapping with confirm screen
- [x] Normalization and validation
- [x] Clustering and matching with thresholds
- [x] Review queue and merge undo
- [x] Demo fixtures produce expected batch summary

## Phase 3: Profiles, masking and freshness
- [x] Employee list and profile pages with provenance
- [x] Masked display and reveal with reason
- [x] Change requests for sensitive fields
- [x] Freshness scoring and dashboard widget
- [x] Nudge job and no-login confirm page

## Phase 4: Approvals engine
- [x] Leave request form and day counting
- [x] Policy rules engine with default auto-approve rule
- [x] Routing with delegation
- [x] Signed action links
- [x] Reminder and escalation job
- [x] Request timeline

## Phase 5: Pre-payroll check and export
- [x] All 8 check rules
- [x] Payroll readiness page with fix links
- [x] Overrides with reason
- [x] Generic and Tally CSV export with logging

## Phase 6: Privacy features
- [x] Who viewed my data page
- [x] Denied attempt logging everywhere
- [x] Offboarding and retention job
- [x] Log integrity verification page

## Phase 7: Reports and dashboard
- [x] Query spec schema and compiler
- [x] AI spec generation with refusal path
- [x] Presets per role
- [x] Role dashboards with metrics

## Phase 8: Hardening and demo
- [ ] Security headers, rate limits, upload checks
- [ ] Full demo seed and fixtures
- [ ] End-to-end demo test passes
- [ ] Mobile layout pass at 360 px
- [ ] README quick start verified on a clean machine
