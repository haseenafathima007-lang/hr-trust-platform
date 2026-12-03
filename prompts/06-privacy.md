# Phase 6: Visible privacy

**Goal:** employees can see who looked at their data, every denied attempt is recorded, exits revoke access on time, and anyone can prove the logs were not tampered with.
**Spec IDs:** PRV-3 to PRV-6 (PRV-1 and PRV-2 done in Phases 1 and 3)
**Build model:** Codex, GPT-5.3-Codex, reasoning high
**Verify model:** Claude Code, **Opus 5.5**
**Branch:** `phase-6/privacy`
**Time budget:** 2 to 4 hours

---

## Master prompt (paste into Codex)

```text
You are a senior engineer focused on privacy engineering and India's DPDP Act 2023 (design support, not legal advice). Build the privacy features that make our security visible.

FIRST: read AGENTS.md, docs/PRODUCT_SPEC.md §4.5, docs/SECURITY_MODEL.md (all), docs/DATA_MODEL.md §8, docs/API.md "Employees" (access-log, offboard) and "Admin", plus src/lib/audit and src/lib/crypto.

TASK:

1. Complete denied-attempt logging (PRV-3):
   - Create src/lib/auth/guard.ts: guardSubjectAccess({ session, subjectEmployeeId, field, need: 'view'|'reveal'|'export' }) that checks the permission matrix in SECURITY_MODEL §3 in code (mirror of RLS, used for nicer errors and logging) and on failure writes access_log 'denied' then throws FORBIDDEN.
   - Encode the matrix once in src/lib/auth/permissions.ts as data and unit-test every cell against SECURITY_MODEL §3.
   - Audit all existing routes that touch another employee's data (employees, reveal, access-log, payroll export, review items) and make them use the guard. List every route you changed in the report.
   - When RLS hides a row (null result) for a direct lookup by id by an authenticated user who lacks permission, also log 'denied' (without confirming the row exists in the response: still return 404).

2. Who viewed my data (PRV-4):
   - GET /api/employees/:id/access-log: self or hr/admin. Paged, newest first. Returns { when, actorName, actorRole, field (human label), action, reason }. For the subject's own view, show actor name and role; this transparency is the point.
   - Page /privacy (employee's own) and /employees/[id]/privacy (hr/admin): a timeline grouped by day; filters: All, Reveals, Exports, Denied. Denied rows visibly marked with an icon and the word "Blocked". A summary at top: "In the last 30 days: N views, N reveals, N exports, N blocked attempts."
   - A short "Your data" panel on /privacy listing each data category, its purpose (from a config file src/lib/privacy/purposes.ts), retention period from org settings, and who can see it (from the permission matrix). This supports DPDP notice and purpose principles.

3. Offboarding and retention (PRV-5):
   - POST /api/employees/:id/offboard { exitDate } (hr/admin): validates date, sets employees.date_of_exit, inserts offboarding row with anonymize_after computed from org retention settings (personal data: exitDate + personalYears; payroll-linked records kept for payrollYears).
   - src/jobs/offboarding.ts (daily): for offboarding rows with exit_date ≤ today and access_revoked_at null: set status 'exited', revoke all action tokens for that employee (as recipient and subject), sign out all sessions for the linked auth user (admin API: sign out / delete refresh tokens), downgrade profile role to 'employee' and mark it disabled (add profiles.disabled boolean in a migration; middleware and getSession must reject disabled users), set access_revoked_at, audit-log.
     For rows with anonymize_after ≤ today and anonymized_at null: replace personal fields (name → "Former employee <short id>", email, phone, address, DOB, emergency contact → null), delete employee_sensitive except what payroll retention requires (keep bank_account_hash only), keep leave/attendance/salary rows linked by id, set anonymized_at, audit-log. Never delete audit_log or access_log rows.
     Idempotent; wire /api/cron/offboarding and pnpm jobs:run.
   - UI: "Offboard" action on employee profile (hr/admin) with date picker and a confirmation listing what will happen.

4. Log integrity (PRV-6):
   - GET /api/admin/log-integrity (admin): runs verifyChain for audit_log and access_log of the org.
   - Page /admin/integrity: two cards (Audit log, Access log) showing "Intact · N entries · last checked <time>" or "Broken at entry #id", with a "Check now" button. Explain in one sentence what a hash chain proves.
   - Make sure verifyChain recomputation in TypeScript exactly matches the SQL hash function (shared canonical JSON rules); add a test that writes rows via SQL and verifies in TS.

5. Tests:
   - Unit: permissions matrix cells.
   - Integration: manager tries to reveal salary → 403 + 'denied' row visible to the subject via access-log API; manager GET another team's employee by id → 404 + 'denied' row; offboarding job revokes tokens and blocks login for the exited user; anonymization keeps leave/attendance and logs, removes personal fields; job idempotent; tampering one access_log row makes integrity check fail at that id.
   - E2E: Manoj tries to view a non-report's salary (blocked), Esha logs in and sees "Blocked" entry on /privacy.

FINISH: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e. Report files, results, the list of routes now using the guard, and anything not verified.
```

---

## Verification prompt (paste into Claude Code, Opus 5.5)

```text
You are a privacy and security auditor. Do not modify files. Find any way someone can see personal data without it showing up in the subject's access log, or keep access after leaving.

Read AGENTS.md, docs/PRODUCT_SPEC.md §4.5, docs/SECURITY_MODEL.md, prompts/06-privacy.md, src/lib/auth/**, src/lib/audit/**, src/lib/privacy/**, src/jobs/offboarding.ts, all route handlers under src/app/api, and the tests.

Run pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e.

Check with evidence:
1. PRV-1..PRV-6 table: ID → implementation → test → PASS/FAIL.
2. Enumerate EVERY route handler and server action that returns data about an employee other than the caller. For each: does it go through guardSubjectAccess or an equivalent logged path? Any unlogged path to sensitive or contact data is BLOCKING.
3. Permission matrix in code matches SECURITY_MODEL §3 cell by cell, and matches RLS (spot-check 5 cells against migrations).
4. 404 vs 403: responses never confirm existence of an employee the caller cannot see.
5. Offboarding: after the job runs, can the exited user (a) use an existing session cookie, (b) refresh a token, (c) use an action link, (d) log in again? Show evidence for each.
6. Anonymization removes personal fields, keeps logs, keeps payroll-retention data, and is idempotent. Does any view, export or report still show the old name afterwards?
7. Hash chain: TS and SQL hashing are byte-identical (key order, timestamp format, null handling). Concurrent appends cannot fork the chain.
8. Access-log page shows actor name and role to the subject, and filters work.

Report using prompts/README.md "Report format".
```

---

## Expected outputs

**Files**
```
supabase/migrations/0012_profiles_disabled.sql (or next number)
src/lib/auth/{permissions,guard}.ts, src/lib/privacy/purposes.ts
src/jobs/offboarding.ts, src/app/api/cron/offboarding/route.ts
src/app/api/employees/[id]/{access-log,offboard}/route.ts, src/app/api/admin/log-integrity/route.ts
src/app/(app)/privacy/page.tsx, src/app/(app)/employees/[id]/privacy/page.tsx, src/app/(app)/admin/integrity/page.tsx
tests/unit/permissions.test.ts, tests/integration/{privacy,offboarding,integrity}.test.ts, tests/e2e/privacy.spec.ts
```

**Results**
| Scenario | Expected |
| --- | --- |
| Manoj requests a salary reveal | 403, and Esha's /privacy shows "Blocked · Manoj Manager (manager) · Salary" |
| Offboard an employee with today's date, run jobs | their session stops working, their links fail, login refused |
| Admin integrity page on seed data | both logs "Intact" |
| Tamper a row in SQL, check again | "Broken at entry #N" |

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md and docs/SECURITY_MODEL.md. A privacy auditor checked Phase 6 and found problems. For each BLOCKING issue add a failing test, then fix. Every path that returns another person's data must log through src/lib/audit.

<paste verification report here>

Run pnpm verify, pnpm test:integration, pnpm test:e2e. Report each issue → test → fix → result.
```

**PR title:** `feat(privacy): who viewed my data, denied logging, offboarding and log integrity (Phase 6)`
