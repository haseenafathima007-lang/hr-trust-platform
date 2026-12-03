# Architecture

## 1. Overview

One Next.js application talks to one Supabase project. All features read from and write to a single set of employee records. Access rules wrap everything and are enforced in Postgres.

```mermaid
flowchart TD
    subgraph Sources
        S1[Spreadsheets / CSV]
        S2[Scanned forms]
        S3[Email text]
    end
    S1 --> ING
    S2 --> ING
    S3 --> ING
    ING[Ingestion: parse, map, normalize, match] --> RQ[Review queue]
    ING --> SOT
    RQ --> SOT[(Single source of truth: employees, employee_sensitive, field_provenance)]
    FRS[Freshness scoring and nudges] <--> SOT
    APR[Approvals engine] <--> SOT
    SOT --> PAY[Pre-payroll check] --> EXP[CSV export]
    SOT --> RPT[Plain-language reports]
    subgraph Access[Access model: RLS, encryption, access_log, audit_log]
        SOT
        FRS
        APR
        PAY
        RPT
    end
```

## 2. Components

| Component | Location | Responsibility |
| --- | --- | --- |
| Web app | `src/app` | Pages for each role, mobile-first, plus no-login action pages under `/a/[token]` |
| Route handlers | `src/app/api` | Thin: validate with Zod, check session, call `src/lib` |
| Ingestion | `src/lib/ingest` | Parse files, map columns (AI or rules), normalize, cluster, match, create review items |
| Freshness | `src/lib/freshness` | Score fields and records, choose nudges |
| Approvals | `src/lib/approvals` | Leave state machine, policy rules, routing, tokens, escalation |
| Payroll | `src/lib/payroll` | Check rules, flag storage, export formats |
| Reports | `src/lib/reports` | Query spec schema, AI spec generation, compiler, presets |
| Crypto | `src/lib/crypto` | AES-256-GCM field encryption, HMAC hashing, token generation and hashing |
| Audit | `src/lib/audit` | Hash-chained writers for `audit_log` and `access_log` |
| Actions | `src/lib/actions` | Issue, verify and consume single-use action tokens for no-login pages; the verified token is the authorization |
| AI provider | `src/lib/ai` | One interface, adapters for mock, OpenAI, Anthropic |
| Notifications | `src/lib/notify` | One interface, adapters for console outbox, SMTP, WhatsApp |
| Jobs | `src/jobs` | Escalations (every 15 min), freshness nudges (daily), offboarding and retention (daily) |

## 3. Key flows

### 3.1 Import
1. HR uploads files → `import_batches` + `import_files` rows, files stored in Supabase Storage bucket `imports` (private).
2. Parse sheets to rows; OCR scans to text then key-value pairs.
3. Propose column mapping: AI mapper (masked samples) → Zod validate → fall back to synonyms mapper. HR confirms.
4. Normalize each row; collect validation errors.
5. Cluster rows inside the batch; then match each cluster against existing employees.
6. Apply thresholds: auto-link, review, or create. Write provenance and `merge_log`.
7. Show batch summary and review queue.

### 3.2 Leave approval
1. Employee submits → rules engine runs.
2. Auto-approve, or route to manager or delegate, issue tokens, notify.
3. Approver taps link → `/a/[token]` validates hash, expiry, recipient, unused → applies decision.
4. Job every 15 min: reminders at 24 h, escalation at 48 h with fresh tokens.

### 3.3 Sensitive read
1. Page asks server for a masked view: `*_last4` only. Logged as `view`.
2. User clicks Reveal and enters a reason → server checks role, decrypts one field, logs `reveal`, returns value once.
3. A role without access → server returns 403 and logs `denied`.

## 4. Technology choices

| Choice | Why |
| --- | --- |
| Next.js App Router | One codebase for UI, API and server actions; fast to demo |
| Supabase | Postgres RLS gives database-level permissions; auth and storage included; runs locally in Docker |
| App-level AES-GCM | The encryption key never reaches the database, so a database dump alone exposes nothing |
| Query spec instead of AI-written SQL | Removes SQL injection and data-leak risk from the reporting feature |
| Provider interfaces with mocks | Demo and tests work offline and deterministically |
| Hash-chained logs | Tampering with history is detectable, a strong privacy story for judges |

## 5. Environments

| Env | Database | AI | Notifications |
| --- | --- | --- | --- |
| local | Supabase CLI (Docker) | `mock` by default | `console` outbox |
| demo | Supabase cloud project | `openai` or `anthropic` | `console` or `smtp` |
| test (CI) | none for unit; Supabase CLI for integration | `mock` | `console` |

## 6. Scheduled jobs

| Job | Schedule | Entry |
| --- | --- | --- |
| escalations | every 15 min | `src/jobs/escalations.ts` |
| freshness-nudges | daily 09:00 IST | `src/jobs/freshness.ts` |
| offboarding-retention | daily 01:00 IST | `src/jobs/offboarding.ts` |

Each job is also exposed at `POST /api/cron/<job>` guarded by `CRON_SECRET`, and can be run locally with `pnpm jobs:run`.
