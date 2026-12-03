# AGENTS.md

Instructions for AI coding agents (Codex, Claude Code and others) working in this repository. Read this file fully before every task.

## 1. What we are building

HR Trust Platform turns messy HR data into one trusted, protected employee record, then uses it for approvals, payroll checks and reporting. Read these before writing code:

- `docs/PRODUCT_SPEC.md`: features, users, acceptance criteria
- `docs/ARCHITECTURE.md`: components and how they connect
- `docs/DATA_MODEL.md`: tables, columns, enums, RLS rules
- `docs/SECURITY_MODEL.md`: threat model and security rules
- `docs/API.md`: route contracts

If code and docs disagree, stop and report the conflict. Do not silently pick one.

## 2. Stack (do not change without an ADR in `docs/DECISIONS.md`)

- Next.js App Router, TypeScript `strict: true`, Tailwind CSS
- Supabase: Postgres, Auth, row-level security (RLS)
- Zod for every input boundary (forms, route handlers, AI output, file rows)
- Vitest for unit and integration tests, Playwright for end-to-end tests
- pnpm only. Never use npm or yarn commands.

## 3. Commands

```bash
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
pnpm test            # vitest unit tests
pnpm test:integration # vitest against local supabase (from Phase 1)
pnpm test:e2e        # playwright
pnpm db:start        # local supabase
pnpm db:reset        # migrations + seed
pnpm db:types        # regenerate src/lib/db/types.ts from the local database
pnpm jobs:run        # run scheduled jobs once
pnpm verify          # lint + typecheck + unit tests
pnpm verify:full     # verify + integration tests (from Phase 1)
```

Run `pnpm verify` (and `pnpm test:integration` from Phase 1 on, when Docker is available) before you say a task is done. If a command cannot run in your environment (no Docker, no network), say so explicitly and list what you could not verify.

## 4. Folder layout

```
src/
  app/                     Next.js routes (UI and route handlers)
    (auth)/                login
    (app)/                 signed-in pages
    api/                   route handlers
    dev/outbox/            dev-only page listing sent notifications
  components/              shared UI components
  lib/
    db/                    supabase clients, generated types
    auth/                  session helpers, role checks
    crypto/                field encryption (AES-256-GCM), token signing
    audit/                 audit_log and access_log writers
    actions/               no-login action tokens: issue, verify, consume (approvals, nudges)
    ingest/                parsing, column mapping, normalization, matching
    freshness/             scoring and nudge selection
    approvals/             state machine, policy rules, escalation
    payroll/               checks and export formats
    reports/               query spec schema, compiler, presets
    ai/                    LLM provider interface + mock, openai, anthropic adapters
    notify/                notification provider interface + console, smtp, whatsapp
  jobs/                    scheduled job entry points
supabase/
  migrations/              numbered SQL migrations
  seed.sql                 demo organization and users
tests/
  unit/  integration/  e2e/  fixtures/
```

## 5. Non-negotiable rules

### Security
1. **Permissions live in the database.** Every table has RLS enabled with explicit policies. Hiding a button is never the access control.
2. **The Supabase service-role client (`src/lib/db/admin.ts`) may be imported only from:** `src/jobs/**`, `src/app/api/cron/**`, `src/lib/audit/**`, `src/lib/notify/**`, `src/lib/actions/**` (token-authorized, no-login action handlers, where the verified token is the authorization), `scripts/**` (seed and demo-reset scripts run locally by developers, never bundled into the app) and `tests/integration/**` (test helpers that create users and reset data against the local database). Everything else uses the user's session client so RLS applies. An ESLint rule enforces this list.
3. **Sensitive fields** (PAN, Aadhaar, bank account number, salary amounts) are encrypted with AES-256-GCM in application code before insert. Store ciphertext plus a `*_last4` column for masked identifiers. Salary amounts use a fixed mask and have no last-four columns. The key comes from `FIELD_ENCRYPTION_KEY` and never touches the database.
4. **Every read of a sensitive field** writes a row to `access_log`, including denied attempts.
5. **`audit_log` and `access_log` are append-only.** No UPDATE or DELETE policies. Each row stores `prev_hash` and `hash` (SHA-256 of previous hash + row content).
6. **Action links** (approvals, nudges) use signed, single-use tokens. Store only the SHA-256 hash of the token. Tokens expire after 72 hours and are bound to one recipient.
7. **No real personal data** anywhere in the repo. Seed and fixtures use obviously fake names, `@example.com` emails, and invalid-format IDs where needed.
8. **Never log secrets, tokens or decrypted sensitive values.**

### AI usage
9. All model calls go through `src/lib/ai/provider.ts`. Never call a vendor SDK directly from features.
10. **Never send employee personal data to a model.** Column mapping sends headers plus at most 3 sample rows with values masked by `maskSample()`. Reporting sends the question plus the reporting schema only.
11. Every model response is parsed with a Zod schema. On parse failure, retry once, then fall back to a deterministic path. Never execute model output as code or raw SQL.
12. `LLM_PROVIDER=mock` must make every feature work offline with deterministic output. Tests always use the mock.

### Payroll scope
13. We **validate payroll inputs and export them**. We never compute PF, ESI, PT, TDS or net pay. Copy and UI must say "payroll inputs", not "payroll".

### Code quality
14. TypeScript strict, no `any` unless commented with the reason.
15. Business logic lives in `src/lib/**` as pure functions where possible, with unit tests. Route handlers and pages stay thin.
16. Every route handler: validate input with Zod, check the session, return typed JSON errors `{ error: { code, message } }`.
17. Database changes only through new files in `supabase/migrations/`. Never edit a migration that has been merged.
18. After any migration, run `pnpm db:types` and commit the regenerated types.

## 6. Definition of done (every task)

- [ ] `pnpm verify` passes
- [ ] New logic has unit tests; new tables have RLS tests in `tests/integration/rls/`
- [ ] No secrets, real personal data or service-role usage in user paths
- [ ] Docs updated if behaviour, schema or API changed (`docs/DATA_MODEL.md`, `docs/API.md`)
- [ ] `docs/ROADMAP.md` checkbox ticked for the finished item
- [ ] Final message lists: files changed, commands run with results, anything not verified, follow-ups

## 7. Working style

- Do one phase at a time. Do not start work from a later phase.
- Prefer small, reviewable commits with Conventional Commit messages (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
- If a requirement is ambiguous, choose the simplest option that satisfies `docs/PRODUCT_SPEC.md`, and record the choice in your final message.
- Do not add dependencies beyond those named in the phase prompt without explaining why in your final message.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
