# Roadmap

Tick items as they merge. Each phase has its prompts in `prompts/`.

## Phase 0: Repository bootstrap
- [x] Next.js + TypeScript strict + Tailwind app runs
- [x] ESLint, Prettier, Vitest, Playwright configured
- [x] `pnpm verify` script and CI workflow pass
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
- [x] Security headers, rate limits, upload checks
- [x] Full demo seed and fixtures
- [x] End-to-end demo test passes
- [x] Mobile layout pass at 360 px
- [ ] README quick start verified on a clean machine (verified from a clean copy on the development machine; see Known gaps)

## Known gaps

- **Clean machine:** the quick start was verified from a clean copy of the repository (no `node_modules`, no `.env.local`, no OCR cache) on the development laptop, with its pnpm store and Docker images already present. A truly fresh machine was not tried.
- **Rate limits are in memory** (`src/lib/rate-limit.ts`): per server process, reset on restart, not shared between instances. Production needs a shared store. Per-IP limits need `TRUST_PROXY=true` behind a proxy that overwrites forwarding headers.
- **Content-Security-Policy keeps `'unsafe-inline'` for scripts and styles.** Next.js streams inline scripts; removing it needs per-request nonces, which would make every page dynamic. `'unsafe-eval'` is development only.
- **Real AI providers** (OpenAI, Anthropic) are wired but untested here; everything was verified with `LLM_PROVIDER=mock`.
- **Real notification providers** (SMTP, WhatsApp) are wired but untested; the demo uses the console outbox, which exists only outside production builds (ADR-008).
- **Direct database reads** of contact and private details now go through logged functions (0019). Work fields (name, department, designation, location) are still readable through PostgREST by allowed roles without a log row; they are Internal data.
- **Anonymization leaves names** in notifications already sent to other people, payroll flag text, unmatched import rows and the original import files in storage.
- **Leave routes** do not use the permission guard; hidden requests return 404 without a `denied` row.
- **Payroll record purge** after `payroll_retain_until` is recorded but not implemented.
- **Dashboard median approval time** reads raw rows, capped by PostgREST at 1000 per request.
- **Page headers**: most pages use the shared `PageHeader`; the profile, privacy, log integrity and payroll check pages keep their own heading layout.
- **Admin role changes** (`PATCH /api/admin/users/:id/role`) are documented in the API but not built; roles come from the seed.
