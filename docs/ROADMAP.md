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
- [ ] Crypto module (AES-GCM, HMAC, tokens) with tests
- [ ] Hash-chained audit and access log writers with tests
- [ ] Supabase Auth login and role-aware layout
- [ ] Seed: demo org and 5 demo users
- [x] RLS integration tests per role

## Phase 2: Ingestion and review queue
- [ ] Upload and batch creation
- [ ] Sheet parsing and OCR
- [ ] AI and rule-based column mapping with confirm screen
- [ ] Normalization and validation
- [ ] Clustering and matching with thresholds
- [ ] Review queue and merge undo
- [ ] Demo fixtures produce expected batch summary

## Phase 3: Profiles, masking and freshness
- [ ] Employee list and profile pages with provenance
- [ ] Masked display and reveal with reason
- [ ] Change requests for sensitive fields
- [ ] Freshness scoring and dashboard widget
- [ ] Nudge job and no-login confirm page

## Phase 4: Approvals engine
- [ ] Leave request form and day counting
- [ ] Policy rules engine with default auto-approve rule
- [ ] Routing with delegation
- [ ] Signed action links
- [ ] Reminder and escalation job
- [ ] Request timeline

## Phase 5: Pre-payroll check and export
- [ ] All 8 check rules
- [ ] Payroll readiness page with fix links
- [ ] Overrides with reason
- [ ] Generic and Tally CSV export with logging

## Phase 6: Privacy features
- [ ] Who viewed my data page
- [ ] Denied attempt logging everywhere
- [ ] Offboarding and retention job
- [ ] Log integrity verification page

## Phase 7: Reports and dashboard
- [ ] Query spec schema and compiler
- [ ] AI spec generation with refusal path
- [ ] Presets per role
- [ ] Role dashboards with metrics

## Phase 8: Hardening and demo
- [ ] Security headers, rate limits, upload checks
- [ ] Full demo seed and fixtures
- [ ] End-to-end demo test passes
- [ ] Mobile layout pass at 360 px
- [ ] README quick start verified on a clean machine
