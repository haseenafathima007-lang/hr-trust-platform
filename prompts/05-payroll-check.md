# Phase 5: Pre-payroll anomaly check and export

**Goal:** catch costly payroll-input errors before the payroll run, block export until they are fixed or justified, and export clean files to existing payroll tools.
**Spec IDs:** PAY-1 to PAY-5
**Build model:** Codex, GPT-5.3-Codex, reasoning medium
**Verify model:** Claude Code, Sonnet 5.5
**Branch:** `phase-5/payroll-check`
**Time budget:** 2 to 4 hours

---

## Master prompt (paste into Codex)

```text
You are a senior engineer who has worked on payroll systems in India. Scope is strictly payroll INPUT validation and export. Never compute PF, ESI, PT, TDS or net pay (AGENTS.md rule 13, ADR-004).

FIRST: read AGENTS.md, docs/PRODUCT_SPEC.md §4.4 (PAY-1..PAY-5), docs/DATA_MODEL.md §5 and §6, docs/API.md "Payroll inputs", docs/DEMO_SCRIPT.md, and reuse src/lib/crypto, src/lib/audit, src/lib/approvals/workingDays.

TASK:

1. src/lib/payroll/checks/: one file per check code from PAY-2, each exporting
     { code, severity, run(ctx): Promise<Flag[]> }
   where ctx = { period (first day of month), orgId, db (user session client), decrypt helper limited to gross for PAY_OUTLIER, now }.
   Flag = { employeeId, code, severity, message (plain English with specifics, e.g. "Absent on 12 Mar and 13 Mar with no approved leave"), fixUrl (relative page to fix it) }.
   Rules exactly as PAY-2. Details:
   - ABSENT_NO_LEAVE: working days only (use workingDays/holidays); group consecutive days into one flag per employee.
   - MISSING_BANK: active on any day of the period.
   - UNAPPROVED_SALARY_CHANGE: salary_records with effective_from in the period and approved_by null.
   - EXITED_PAID_FULL_MONTH: date_of_exit inside the period and any attendance 'present' after it.
   - DUPLICATE_BANK: group active employees by bank_account_hash, flag every member of a group size > 1 (message names the other employee).
   - STALE_BANK: provenance verified_at older than 180 days (reuse src/lib/freshness).
   - JOINER_NO_DOCS: date_of_joining in period and pan_enc null.
   - PAY_OUTLIER: needs ≥ 3 previous months of salary_records; |gross − mean| > 2·stddev; if stddev is 0, flag when gross differs from mean by > 20%. Decryption happens server-side only and writes no access_log row per employee (system check), but the check run itself is audit-logged.
   Each check gets unit tests with small in-memory fixtures (abstract the data access so checks are testable without a DB).

2. src/lib/payroll/service.ts:
   - runCheck(period): payroll/hr/admin only; creates payroll_checks row 'running', runs all checks in parallel, replaces flags for that check, stores stats { employees, clean, critical, warning, by_code }, sets 'done', audit-logs. Re-running for the same period creates a new check and keeps history.
   - overrideFlag(flagId, reason ≥ 15 chars): hr/admin only; sets resolved, override_reason, overridden_by; audit-logs.
   - Flags are also auto-resolved on re-run when the underlying problem is gone (they simply do not reappear).
   - canExport(checkId) → false if any unresolved critical flags.
   - exportCsv(checkId, format): if !canExport → AppError CONFLICT with count of blockers. Build rows per docs/API.md columns. working_days, present_days, paid_leave_days, lop_days computed from attendance and approved leave (LOP leave type counts as lop). Decrypt bank_account, pan, monthly_gross server-side, write one access_log row per employee with action 'export' and reason "Payroll export <period> <format>", insert payroll_exports row. CSV must be RFC 4180 (quote fields with commas/quotes/newlines) and guard against CSV injection (prefix cells starting with = + - @ with a single quote). Response headers: Content-Disposition attachment, Cache-Control no-store.

3. Seed for the demo (extend scripts/seed.ts): for the current month up to today, attendance for all seeded employees (mostly present), plus exactly these planted problems so the demo shows 3 critical flags:
   - Esha Employee absent 2 working days with no leave (ABSENT_NO_LEAVE)
   - a new joiner this month with no bank details (MISSING_BANK) and no PAN (JOINER_NO_DOCS warning)
   - two different employees sharing one bank account hash (DUPLICATE_BANK, counts as one "error" story in the demo though it flags both people)
   Also 3 months of salary history for everyone, one employee with a +40% unapproved change this month (UNAPPROVED_SALARY_CHANGE) — make this one approved_by set in seed by default and controlled by a SEED_PLANT_SALARY_ISSUE flag (default false) so the demo shows exactly 3 critical stories. Document this in docs/DEMO_SCRIPT.md.

4. Pages:
   - /payroll (payroll, hr, admin): period picker (default current month), "Run pre-payroll check" button, history of checks.
   - /payroll/checks/[id]: readiness header: "Ready to export" (green + check icon + text) or "N critical issues block export" (red + icon + text); stat tiles: employees, clean, critical, warnings; flags table grouped by severity with employee, code label in plain words, message, "Fix" link, and "Override" (hr/admin) opening a reason dialog. Export buttons (Generic CSV, Tally CSV) disabled with a tooltip explaining why when blocked.
   - Fix links go to the relevant page (attendance flags → /leave?employee=..., bank → /employees/[id]#bank, salary → /employees/[id]#salary).
   - Wording uses "payroll inputs" everywhere, never "run payroll".

5. Tests:
   - Unit: each check with positive and negative cases; CSV escaping and injection guard; day counting.
   - Integration: on seed data runCheck yields exactly the planted critical flags; export blocked → override all criticals → export succeeds; export writes one access_log 'export' row per employee; manager and employee roles get 403 on all payroll endpoints; exported CSV contains no ciphertext.
   - E2E: payroll user runs check, sees 3 critical issues, export disabled.

FINISH: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e. Report files, results, the flag list produced on seed data, the first 3 lines of each exported CSV with sensitive values redacted in your report, and anything not verified.
```

---

## Verification prompt (paste into Claude Code, Sonnet 5.5)

```text
You are a reviewer with payroll-operations experience. Do not modify files. Verify Phase 5.

Read AGENTS.md, docs/PRODUCT_SPEC.md §4.4, docs/DECISIONS.md ADR-004, prompts/05-payroll-check.md, src/lib/payroll/**, payroll routes and pages, seed changes and tests.

Run pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e.

Check with evidence:
1. PAY-1..PAY-5 table: ID → implementation → test → PASS/FAIL. Each of the 8 check codes has positive and negative tests.
2. No statutory calculation anywhere (search for pf, esi, tds, professional tax, net pay). Copy says "payroll inputs".
3. Day counting: walk through one employee with a weekend, a holiday, 1 approved CL day and 1 LOP day in a month; confirm working/present/paid_leave/lop values.
4. Export is impossible while unresolved critical flags exist, including by calling the API directly.
5. Export: RFC 4180 quoting, CSV-injection guard, no-store headers, one access_log 'export' row per employee, no ciphertext in output.
6. Overrides require hr/admin and a reason ≥ 15 chars, and are audit-logged.
7. PAY_OUTLIER handles < 3 months of history and zero stddev without crashing or false positives.
8. Seed produces exactly the 3 critical demo stories documented in docs/DEMO_SCRIPT.md.
9. Payroll endpoints deny employee and manager roles.

Report using prompts/README.md "Report format". Export bypass or any statutory calculation is BLOCKING.
```

---

## Expected outputs

**Files**
```
src/lib/payroll/checks/{absentNoLeave,missingBank,unapprovedSalaryChange,exitedPaidFullMonth,duplicateBank,staleBank,joinerNoDocs,payOutlier,index}.ts
src/lib/payroll/{service,export,days}.ts
src/app/api/payroll/**, src/app/(app)/payroll/{page,checks/[id]/page}.tsx
scripts/seed.ts (extended), docs/DEMO_SCRIPT.md (updated)
tests/unit/payroll/*.test.ts, tests/integration/payroll*.test.ts, tests/e2e/payroll.spec.ts
```

**Results on seed data**
| Flag | Severity | Count |
| --- | --- | --- |
| ABSENT_NO_LEAVE | critical | 1 (Esha) |
| MISSING_BANK | critical | 1 (new joiner) |
| DUPLICATE_BANK | critical | 2 (both people sharing the account) |
| JOINER_NO_DOCS | warning | 1 |
| STALE_BANK | warning | several (from backdated seed) |

Export blocked until the 3 stories are fixed or overridden; then two CSVs download.

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md, docs/PRODUCT_SPEC.md §4.4 and ADR-004. A reviewer checked Phase 5 and found problems. For each BLOCKING issue add a failing test, then fix. Keep checks as independent modules.

<paste verification report here>

Run pnpm verify, pnpm test:integration, pnpm test:e2e. Report each issue → test → fix → result.
```

**PR title:** `feat(payroll): pre-payroll input checks, overrides and CSV export (Phase 5)`
