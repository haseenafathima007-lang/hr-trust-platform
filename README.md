# HR Trust Platform

> Every HR tool assumes your data is already clean. Ours starts with your mess.

HR Trust Platform turns scattered HR data (spreadsheets, scanned paper forms, email threads) into one trusted, protected system of record. It then keeps that record accurate, uses it for fast approvals, and checks payroll inputs before every run.

**Target users:** Indian SMEs with 50 to 500 employees, including frontline staff who have no company email or laptop.

## The problem

Organizations manage HR through spreadsheets, paper forms, email and disconnected systems. That causes:

- duplicate and outdated employee records
- slow approvals
- manual, error-prone payroll preparation
- limited reporting
- weak protection of sensitive employee data

These symptoms come from three root causes. Each feature below targets at least one of them.

| Root cause | Features that fix it |
| --- | --- |
| No single source of truth | Zero-migration ingestion, data freshness scoring |
| No workflow engine | One-tap approvals with escalation, pre-payroll anomaly check |
| No access model | Field-level access, masking, Who viewed my data, audit log |

## Core features

1. **Zero-migration ingestion.** Upload messy files. The system maps columns, removes duplicates, builds one golden record per employee, and sends real conflicts to a human review queue.
2. **Data freshness scoring.** Every field records its source and last-verified date. Stale fields trigger a one-tap confirmation request to the employee.
3. **Approvals that don't wait.** One-tap approve or reject links, policy-based auto-approval, delegation, and timed escalation.
4. **Pre-payroll anomaly check.** Cross-checks attendance, leave and salary changes, flags errors, and exports a validated file. It does not compute statutory payroll.
5. **Visible privacy.** Field-level permissions enforced in the database, masked sensitive values, and a Who viewed my data page for every employee.
6. **Plain-language reports.** Ask questions in plain English. Answers respect the asker's permissions.

## Tech stack

| Layer | Choice |
| --- | --- |
| App | Next.js (App Router), TypeScript (strict), Tailwind CSS |
| Database and auth | Supabase (Postgres, Auth, row-level security) |
| Validation | Zod |
| File parsing | SheetJS (xlsx), Papa Parse (csv), tesseract.js (OCR) |
| AI | Provider interface with `mock`, `openai` and `anthropic` adapters |
| Notifications | Provider interface with `console` (dev outbox), `smtp`, `whatsapp` adapters |
| Tests | Vitest (unit, integration), Playwright (end-to-end) |
| Package manager | pnpm |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the reasons behind each choice.

## Quick start

Run the Phase 0 app with Node 20.19+ and pnpm 9.

```bash
pnpm install
pnpm dev                          # http://localhost:3000
```

For local sign-in, start Docker and run `pnpm db:start`. Copy `.env.example` to `.env.local`, set the local Supabase keys, a demo password and independent 32-byte base64 field keys. Run `pnpm db:reset` to rebuild the local database and seed Nimbus Retail with 25 employees. Demo accounts are listed in [the demo script](docs/DEMO_SCRIPT.md). The API uses port 55321 and Postgres uses 55322. Run `pnpm verify:full` for unit and database tests. Integration cleanup is restricted to the fixture tenants created by the suite.

## Common scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run the app locally |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript, no emit |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:integration` | Database and RLS tests against local Supabase (added in Phase 1) |
| `pnpm test:e2e` | End-to-end tests (Playwright) |
| `pnpm db:reset` | Rebuild local database from migrations and seed |
| `pnpm jobs:run` | Run scheduled jobs once (escalations, freshness nudges, retention) |
| `pnpm demo:reset` | Reset to the exact demo state (added in Phase 8) |
| `pnpm verify` | lint + typecheck + unit tests, run before every pull request |
| `pnpm verify:full` | verify + integration tests |

## Repository map

```
.
├── AGENTS.md              Instructions for AI coding agents (Codex reads this)
├── CLAUDE.md              Points Claude Code to AGENTS.md
├── docs/                  Product spec, architecture, data model, security, API, demo
├── prompts/               Phase-by-phase build prompts, verification prompts, expected outputs
├── src/                   Application code (created in Phase 0)
├── supabase/              Migrations and seed data (created in Phase 1)
└── tests/                 Test suites (created in Phase 0)
```

## How we build

We build in 9 phases. Each phase has a master prompt for Codex, a verification prompt, and a list of expected outputs. Start at [prompts/README.md](prompts/README.md).

Progress is tracked in [docs/ROADMAP.md](docs/ROADMAP.md).

## Documentation

- [Product spec](docs/PRODUCT_SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Security and threat model](docs/SECURITY_MODEL.md)
- [API reference](docs/API.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Architecture decisions](docs/DECISIONS.md)
- [Roadmap](docs/ROADMAP.md)

## License

MIT. See [LICENSE](LICENSE).
