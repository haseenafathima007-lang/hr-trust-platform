# Phase 3: Profiles, masking, freshness and nudges

**Goal:** employee profiles that show where each value came from, sensitive values masked with logged reveals, sensitive changes approved by HR, and a freshness score that improves through one-tap nudges.
**Spec IDs:** FRS-1 to FRS-6, PRV-2
**Build model:** Codex, GPT-5.3-Codex, reasoning medium
**Verify model:** Claude Code, Sonnet 5.5
**Branch:** `phase-3/profiles-freshness`
**Time budget:** 3 to 4 hours

This phase also builds the shared no-login action-token module (`src/lib/actions`) that Phase 4 reuses for approvals.

---

## Master prompt (paste into Codex)

```text
You are a senior full-stack engineer with a strong eye for privacy UX. Build employee profiles, masking and reveal, change requests, freshness scoring and nudges.

FIRST: read AGENTS.md, docs/PRODUCT_SPEC.md §4.2 and §4.5 (PRV-2), docs/SECURITY_MODEL.md §3 (permission matrix) and §4, docs/DATA_MODEL.md §3 and §7, docs/API.md "Employees" and "Freshness" and "Action links". Reuse src/lib/crypto, src/lib/audit, src/lib/auth.

TASK:

1. Self-service edits without a broad UPDATE policy:
   - New migration: security definer function update_own_profile(changes jsonb) that only allows the columns phone, email, address, emergency_contact_name, emergency_contact_phone, only for auth_employee_id(), validates nothing else is present, updates employees, upserts field_provenance (source 'self_service', confidence 'high', verified_at now()), and calls append_audit. Revoke from anon.
   - HR edits use an hr/admin UPDATE policy on employees (add in the migration if missing) and also update provenance (source 'hr_edit').

2. src/lib/employees/:
   - getProfile(id): returns non-sensitive fields the caller may see, masked sensitive fields as "XXXX-XXXX-" + last4 (or null), provenance per field (source label, file/row if import, verified_at, freshness 0..1). Writes ONE access_log row with action 'view' and field '*masked*' when the viewer is not the subject. Returns 404 (not 403) if RLS hides the row.
   - Sensitive reveal uses revealSensitive from Phase 1.
   - createChangeRequest(field, newValue) for pan, aadhaar, bank_account, ifsc: validate with the Phase 2 normalizers, encrypt, store change_request; notify HR via notifier.
   - decideChangeRequest(id, decision): hr/admin; on approve, write employee_sensitive (encrypted, last4, bank_account_hash), provenance, audit; notify employee.

3. Freshness in src/lib/freshness/ (pure functions + tests):
   - DECAY_DAYS per field from FRS-1; WEIGHTS (bank_account, ifsc, pan = 3; others 1).
   - fieldFreshness(verifiedAt, now, field) per FRS-2 (1.0 inside window, linear to 0 at 2× window, null verifiedAt = 0).
   - recordScore(provenanceRows, now) → 0..100 integer; orgScore(records) → mean of active employees.
   - selectNudges(records, now, lastNudgeByEmployee) → at most one field per employee (the most payroll-critical stale one), skipping employees nudged in the last 7 days and exited employees.
   - Tests with fixed dates covering boundaries (exactly at window, at 2×, beyond, null).

4. Action tokens in src/lib/actions/ (shared with Phase 4):
   - issueToken({ orgId, purpose, subjectId, recipientEmployeeId, ttlHours=72 }) → { url } where url = NEXT_PUBLIC_APP_URL + "/a/" + token; stores token_hash only.
   - verifyToken(token) → the action_tokens row if hash matches, not expired, not used, not revoked; otherwise a typed reason ('invalid'|'expired'|'used'|'revoked'). Constant-time compare.
   - consumeToken(id) marks used_at atomically (UPDATE ... WHERE used_at IS NULL RETURNING) so double-submits cannot both succeed.
   - revokeTokensFor(subjectId, purpose?).
   - This module may use the admin client (AGENTS.md rule 2). Every action writes audit_log with actor = recipient employee's profile.

5. Nudges:
   - src/jobs/freshness.ts: compute scores, selectNudges, create nudges rows, issue 'nudge' tokens, send through notifier on the employee's preferred channel. Message: "Hi <first name>, is your <field label> still <masked value>? Tap to confirm or update: <url>". Return a summary { scanned, nudged }.
   - Wire /api/cron/freshness (CRON_SECRET bearer check) and pnpm jobs:run.
   - POST /api/freshness/nudge for hr to nudge selected employees now (same logic, ignores the 7-day limit only if `force: true` and logs it).

6. Pages (mobile-first, 360 px):
   - /employees (manager, hr, payroll, admin): searchable list with department filter and a freshness badge per row (score and colour plus a text label: Fresh ≥ 80, Ageing 50–79, Stale < 50).
   - /employees/[id]: sections Work, Contact, Identity and Bank, each field showing value, a small "source" line (e.g. "From store_staff_2024.csv row 14 · verified 3 Jan 2026"), and freshness. Sensitive fields masked with a "Reveal" button only for permitted roles; reveal opens a dialog requiring a reason (≥ 10 chars), shows the value for 30 seconds then re-masks. Employees viewing their own profile get "Request change" buttons on sensitive fields and inline edit on self-editable fields.
   - /me redirects to the user's own profile.
   - /change-requests (hr): pending list with approve/reject.
   - /a/[token] (public, no login, noindex, Referrer-Policy no-referrer): for purpose 'nudge' show "Is your <field> still <masked>?" with "Yes, still correct" and "Update"; Update shows a single input validated client and server side; for sensitive fields, Update creates a change request and says HR will confirm. Clear messages for expired/used/invalid links. Phase 4 will add approve/reject purposes to this page, so structure it as a switch on purpose.
   - POST /api/actions/[token] handles the choices.
   - /dev/outbox (only when NODE_ENV !== 'production'): list notifications newest first with clickable links. Essential for the demo.
   - Home dashboard widget for hr/admin: org freshness score and the 10 stalest records (FRS-6).

7. Tests:
   - Unit: freshness functions, selectNudges, masked formatting.
   - Integration: reveal by payroll is logged; reveal by manager is denied and logged as 'denied'; update_own_profile rejects disallowed columns; change request approve updates encrypted value and last4; token single-use under two concurrent consumeToken calls (Promise.all) yields exactly one success; expired token rejected.
   - E2E: employee receives a nudge in /dev/outbox, opens link logged out, confirms; record score increases.

FINISH: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e. Report files, results, the org freshness score before and after running the nudge job and confirming 5 nudges on seed data, and anything not verified.
```

---

## Verification prompt (paste into Claude Code, Sonnet 5.5)

```text
You are a privacy-focused reviewer. Do not modify files. Verify Phase 3.

Read AGENTS.md, docs/PRODUCT_SPEC.md §4.2 and PRV-2, docs/SECURITY_MODEL.md, prompts/03-profiles-freshness.md, and the new code in src/lib/employees, src/lib/freshness, src/lib/actions, src/jobs/freshness.ts, the routes and pages, and the new migration.

Run pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e.

Check with evidence:
1. FRS-1..FRS-6 and PRV-2: table of ID → implementation → test → PASS/FAIL.
2. Recompute by hand: a bank_account verified 270 days ago has freshness 0.5; 400 days ago is 0. Confirm the code agrees.
3. No API response or page ever contains ciphertext or an unmasked sensitive value except the single reveal response. Search code paths that return employee_sensitive data.
4. Every reveal and every denied reveal writes access_log. Viewing another person's profile writes a 'view' row.
5. update_own_profile cannot change department, manager, status, role, or another employee's row. Try to describe an exploit payload and show it is rejected.
6. Action tokens: hashed storage, constant-time compare, 72 h expiry, single-use enforced atomically in SQL (not read-then-write in JS), recipient binding, revocation. Admin client used only inside src/lib/actions, jobs, audit, notify.
7. /a/[token] page sets noindex and Referrer-Policy no-referrer, and leaks nothing on invalid tokens (same message for invalid vs used is acceptable; must not reveal whose token).
8. Nudge job respects the 7-day limit and skips exited employees.
9. /dev/outbox is unreachable when NODE_ENV=production.
10. Freshness badges do not rely on colour alone; reveal dialog is keyboard accessible.

Report using prompts/README.md "Report format". Any unmasked leak, missing access log or non-atomic token use is BLOCKING.
```

---

## Expected outputs

**Files**
```
supabase/migrations/0011_self_service.sql
src/lib/employees/*, src/lib/freshness/*, src/lib/actions/*
src/jobs/freshness.ts, src/app/api/cron/freshness/route.ts
src/app/api/employees/**, src/app/api/change-requests/**, src/app/api/freshness/**, src/app/api/actions/[token]/route.ts
src/app/(app)/employees/{page,[id]/page}.tsx, src/app/(app)/me/page.tsx, src/app/(app)/change-requests/page.tsx
src/app/a/[token]/page.tsx, src/app/dev/outbox/page.tsx
tests/unit/freshness*.test.ts, tests/integration/{reveal,profile,tokens,change-requests}.test.ts, tests/e2e/nudge.spec.ts
```

**Results**
| Check | Expected |
| --- | --- |
| Org freshness score on seed data | a mid value (seed should backdate some verified_at to make this 50–70) |
| After nudge job + 5 confirmations | score rises by a visible amount |
| Manager clicks Reveal | button not shown; direct API call → 403 and a `denied` row |
| Payroll reveals bank account with reason | value shown 30 s, `reveal` row written |
| Same action link used twice | second use shows "This link has already been used" |

**Manual check:** run `pnpm jobs:run`, open `/dev/outbox`, open a nudge link in a private window, confirm, then watch the HR dashboard score move.

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md and docs/SECURITY_MODEL.md. A reviewer checked Phase 3 and found problems. For each BLOCKING issue add a failing test, then fix it. Do not loosen any RLS policy; prefer security definer functions with strict column allow-lists.

<paste verification report here>

Run pnpm verify, pnpm test:integration, pnpm test:e2e. Report each issue → test → fix → result.
```

**PR title:** `feat: profiles, masking, change requests, freshness and nudges (Phase 3)`
