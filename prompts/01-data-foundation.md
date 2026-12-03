# Phase 1: Data foundation, auth and access

**Goal:** the full database schema with row-level security, field encryption, hash-chained logs, login with roles, and demo seed data. Every later phase builds on this, so it gets the strongest model and the strictest review.
**Spec IDs:** PRV-1, PRV-6 (log writers), foundations for all
**Build model:** Codex, **GPT-5.5**, reasoning high
**Verify model:** Claude Code, **Opus 5.5**
**Branch:** `phase-1/data-foundation`
**Time budget:** 3 to 5 hours
**Needs:** Docker running locally for `supabase start`

This phase is split into two Codex tasks. Run Part A, verify it compiles and migrations apply, then run Part B.

---

## Master prompt, Part A: schema and RLS (paste into Codex)

```text
You are a senior backend engineer specialising in Postgres security. This is the most security-critical task in the project. Be precise and conservative.

FIRST: read AGENTS.md, docs/DATA_MODEL.md, docs/SECURITY_MODEL.md and docs/PRODUCT_SPEC.md completely. docs/DATA_MODEL.md is the contract: implement it exactly. If you find a contradiction between docs, stop and list it in your final report rather than guessing.

TASK: Create Supabase migrations for the full schema, RLS helper functions and policies.

1. Migrations in supabase/migrations/, numbered and named:
   0001_extensions_enums.sql      pgcrypto, all enums from DATA_MODEL §1
   0002_identity.sql              organizations, profiles, RLS helper functions (DATA_MODEL §2)
   0003_employees.sql             departments, employees, employee_sensitive, field_provenance, change_requests
   0004_ingestion.sql             import_batches, import_files, import_rows, review_items, merge_log
   0005_leave.sql                 leave_types, leave_balances, leave_requests, action_tokens, policy_rules, delegations, attendance, holidays
   0006_payroll.sql               salary_records, payroll_checks, payroll_flags, payroll_exports
   0007_freshness_notify.sql      nudges, notifications
   0008_audit_privacy.sql         audit_log, access_log, offboarding, report_queries
   0009_reporting_views.sql       v_report_employees, v_report_leave, v_report_attendance (security_invoker = true)
   0010_storage.sql               private storage bucket "imports" with policies: only hr/admin of the same org can insert/select, path prefix = org_id/

2. For every table:
   - enable row level security in the same migration that creates it
   - add org_id (except organizations) with FK and an index
   - add sensible indexes for foreign keys and lookups named in DATA_MODEL (e.g. employees(org_id, email), employees(org_id, phone), action_tokens(token_hash))
   - add updated_at triggers where the table has updated_at
   - add check constraints where the spec defines formats (e.g. leave end_date >= start_date, match_score between 0 and 1)

3. RLS helper functions exactly as listed in DATA_MODEL §2: security definer, stable, set search_path = public, revoke execute from anon.

4. Policies implementing DATA_MODEL §10 and SECURITY_MODEL §3:
   - Write separate policies for select, insert, update, delete. Name them "<table>_<action>_<who>".
   - Every policy restricts to org_id = auth_org_id().
   - employee_sensitive: select for self, hr, admin, payroll; insert/update for hr, admin only; no delete.
   - audit_log and access_log: insert allowed only via a security definer function append_audit(...) / append_access(...) defined in 0008 that computes prev_hash and hash inside the database under pg_advisory_xact_lock(hashtext(org_id::text)). No direct insert, update or delete policies for any role. Hash = encode(digest(prev_hash || canonical_json_text, 'sha256'), 'hex'), first row per org uses 'GENESIS'. canonical_json_text = jsonb_build_object of the row fields (without id, prev_hash, hash) cast to text.
   - access_log select: subject self, hr, admin.
   - Employees cannot update employees table directly (server actions with service checks will handle self-edits in Phase 3; for now no employee update policy).
   - anon role gets nothing on any table.

5. Reporting views: exclude every sensitive column. security_invoker = true.

6. Generate types: run pnpm db:start and pnpm db:reset, then pnpm db:types, commit src/lib/db/types.ts.

7. RLS tests in tests/integration/rls/ using Vitest against the local Supabase:
   - tests/integration/helpers/db.ts: create users via the admin API, sign them in to get per-role clients, and a reset helper that truncates data between test files.
   - For each role (employee, manager, hr, payroll, admin) and each of these tables: employees, employee_sensitive, salary_records, leave_requests, import_batches, payroll_flags, audit_log, access_log, write at least one ALLOW and one DENY test that matches DATA_MODEL §10.
   - Cross-org test: an hr user in org B cannot read any row of org A in any table.
   - Log tests: direct insert/update/delete on audit_log and access_log fails for every role; append_audit() produces a valid chain across 3 rows.
   - Mark these as integration tests (separate vitest project or config) so `pnpm test` runs unit tests only and `pnpm test:integration` runs these. Add the test:integration script and include it in a new script verify:full = verify + test:integration.

CONSTRAINTS:
- Do not build UI or app logic in Part A.
- Do not weaken a policy to make a test pass. If a test fails, the policy or the test is wrong; reason about which against the docs.
- Update docs/DATA_MODEL.md only if you discover a necessary change, and explain it in the report.

FINISH: run pnpm db:reset, pnpm db:types, pnpm verify, pnpm test:integration. Report files, command results (tail of output), the full list of policies created (table, name, command, roles), any doc contradictions, and anything not verified.
```

## Master prompt, Part B: crypto, logs, auth, seed (paste into Codex)

```text
You are a senior full-stack engineer. Part A (schema and RLS) is merged. Now build the core libraries that every feature uses.

FIRST: read AGENTS.md, docs/DATA_MODEL.md, docs/SECURITY_MODEL.md, docs/DEMO_SCRIPT.md and the migrations in supabase/migrations/.

TASK:

1. Supabase clients in src/lib/db/:
   - server.ts: createServerClient (cookie-based session, @supabase/ssr) for route handlers, server components and server actions.
   - browser.ts: browser client with anon key only.
   - admin.ts: service-role client, marked `import 'server-only'`. First line comment: "Allowed importers are listed in AGENTS.md rule 2." Confirm the Phase 0 ESLint rule covers it.

2. Crypto in src/lib/crypto/:
   - fields.ts: encryptField(plain: string): string and decryptField(cipher: string): string using AES-256-GCM, random 12-byte IV, output base64(iv|tag|ciphertext). Key from env FIELD_ENCRYPTION_KEY (32 bytes base64, validate length). last4(value) helper. hashForDuplicate(value) = HMAC-SHA256 with FIELD_HASH_KEY over the normalized value (digits only for bank accounts).
   - decryptField must NOT be exported from the package index; export instead revealSensitive({ supabase, actorId, orgId, employeeId, field, reason }) which: checks role is hr/admin/payroll (and field allowed per SECURITY_MODEL §3), reads ciphertext, decrypts, writes access_log via append_access with action 'reveal', returns the value. On role failure, writes action 'denied' and throws AppError FORBIDDEN.
   - tokens.ts: createActionToken() → { token, tokenHash } (32 random bytes base64url, sha256 hex), hashToken(token), safeEqual(a, b) using timingSafeEqual.
   - Unit tests: round-trip, tamper detection (modified ciphertext fails), wrong key fails, last4, HMAC stability, token uniqueness and hashing.

3. Audit in src/lib/audit/:
   - writeAudit({ supabase, orgId, actorId, entity, entityId, action, before, after }) calls rpc append_audit.
   - writeAccess({ supabase, orgId, actorId, subjectEmployeeId, field, action, reason }) calls rpc append_access.
   - verifyChain({ admin, orgId, table }) recomputes hashes in order and returns { ok, firstBrokenId }.
   - Integration test: write 5 rows, verify ok; tamper one row with the admin client (temporarily disable trigger if needed in test only), verify reports it.

4. Notifications: switch src/lib/notify/console.ts to insert into the notifications table (via admin client inside the notify module, which counts as a writer) and console.log. Keep getOutbox() reading from the table for tests.

5. Auth and roles:
   - src/lib/auth/session.ts: getSession() returning { userId, orgId, role, employeeId } or null; requireRole(...roles) that throws AppError UNAUTHENTICATED/FORBIDDEN.
   - /login page: email + password form using Supabase Auth, mobile-first, accessible. On success redirect to /home.
   - middleware.ts: refresh session cookies; protect everything under (app) route group; leave /, /login, /a/*, /api/health, /api/cron/* and /api/actions/* public.
   - (app)/layout.tsx: top bar with user name and role badge, sign out, and a role-aware nav showing only links the role can use (Home, Employees, Imports, Review, Leave, Payroll, Reports, Privacy, Admin). Links to pages not built yet go to a "Coming soon" page.
   - /home page: "Signed in as <name> (<role>)".

6. Seed (supabase/seed.sql plus a TS seed script if needed for encryption, e.g. scripts/seed.ts run by `pnpm db:seed`, and make db:reset run it):
   - Organization "Nimbus Retail Pvt Ltd" with settings { country: "IN", holidays: [...3 fake dates], retention: { payrollYears: 8, personalYears: 1 } }.
   - Departments: Head Office, Store North, Store South, Store East.
   - The 5 demo users from docs/DEMO_SCRIPT.md with password from DEMO_PASSWORD, each linked to an employee record.
   - 20 additional fictional employees with manager_id set (Manoj manages 8 including Esha), sensitive fields encrypted (fake values, PAN like "ABCDE1234F" pattern but fictional), leave types CL/SL/EL/LOP with balances, one default policy rule from PRODUCT_SPEC APR-2.
   - All names fictional, all emails @example.com, phones +91 9000000xxx pattern.

7. /api/health now checks db with a trivial query and returns db: "ok" or "error".

FINISH: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm build. Log in as each demo user in the dev server and confirm the nav differs by role. Report files, command results, the role-to-nav table you observed, anything not verified.
```

---

## Verification prompt (paste into Claude Code, Opus 5.5)

```text
You are a security-focused database reviewer. Do not modify files. Your job is to find any way a user could read or change data they should not. Assume the builder made subtle mistakes.

Read AGENTS.md, docs/DATA_MODEL.md, docs/SECURITY_MODEL.md, prompts/01-data-foundation.md, then every file in supabase/migrations/, src/lib/crypto/, src/lib/audit/, src/lib/db/, src/lib/auth/, middleware.ts and tests/integration/.

Run: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm build. Record results.

Check and cite evidence for each:
1. RLS is enabled on every table (query pg_tables / pg_class relrowsecurity, list any table without it).
2. Every policy matches DATA_MODEL §10 and SECURITY_MODEL §3. Build a table: table × role × (select/insert/update/delete) → expected vs actual. Flag every mismatch.
3. No policy lacks an org_id = auth_org_id() condition. Cross-org isolation is tested.
4. Helper functions are security definer with fixed search_path, and cannot be abused (e.g. is_manager_of cannot be called to probe other orgs).
5. anon has no access to any table or view; storage bucket "imports" is private and org-scoped.
6. Reporting views contain no sensitive columns and use security_invoker.
7. audit_log/access_log: no role can insert directly, update or delete; append functions lock per org; hash computation is deterministic (check jsonb key ordering and timestamp text formatting — would recomputation in TypeScript match?).
8. Crypto: AES-256-GCM with random IV per call, auth tag checked, key length validated, decryptField not exported for general use, revealSensitive logs both reveal and denied.
9. Tokens: 32 bytes, stored hashed, constant-time compare.
10. Service-role key: list every import of src/lib/db/admin.ts and confirm each is in the AGENTS.md rule 2 allow-list.
11. Seed contains only fictional data (example.com emails, no realistic Aadhaar numbers).
12. Middleware protects (app) routes and leaves only the documented public routes open.
13. Try at least 3 creative attacks in writing (e.g. manager updates own role via profiles, employee inserts a leave_request for someone else, payroll user updates employee_sensitive, user sets org_id on insert to another org) and state whether policies stop each, with evidence.

Report using prompts/README.md "Report format". Any RLS or crypto mismatch is BLOCKING.
```

---

## Expected outputs

**Files**
```
supabase/migrations/0001…0010_*.sql
supabase/seed.sql, scripts/seed.ts
src/lib/db/{server,browser,admin,types}.ts
src/lib/crypto/{fields,tokens,reveal,index}.ts
src/lib/audit/{write,verify,index}.ts
src/lib/auth/session.ts, middleware.ts
src/app/login/page.tsx, src/app/(app)/layout.tsx, src/app/(app)/home/page.tsx, coming-soon page
tests/unit/crypto*.test.ts, tests/integration/rls/*.test.ts, tests/integration/audit.test.ts
```

**Commands**
| Command | Expected result |
| --- | --- |
| `pnpm db:reset` | migrations apply cleanly, seed completes |
| `pnpm test` | all unit tests pass, including crypto |
| `pnpm test:integration` | 80+ RLS tests pass (5 roles × 8 tables × allow/deny, plus cross-org and log tests) |
| `select tablename from pg_tables where schemaname='public' and not rowsecurity;` | zero rows |
| `/api/health` | `"db":"ok"` |

**Manual check**
| Login | Nav shows |
| --- | --- |
| employee | Home, Leave, Reports, Privacy |
| manager | Home, Employees, Leave, Reports, Privacy |
| hr | all except Admin |
| payroll | Home, Employees, Payroll, Reports |
| admin | all |

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md, docs/DATA_MODEL.md and docs/SECURITY_MODEL.md. A security reviewer checked Phase 1 and found problems. Fix every BLOCKING issue. For RLS issues, fix the policy in a NEW migration (do not edit merged migrations; if this branch is unmerged you may edit its own migrations). Add a failing test for each issue first, then fix it so the test passes.

<paste verification report here>

Run pnpm db:reset, pnpm verify, pnpm test:integration. Report each issue → test added → fix (file:line) → result.
```

**PR title:** `feat: schema, RLS, field encryption, audit logs, auth and seed (Phase 1)`
