# Phase 8: Hardening and demo readiness

**Goal:** close security gaps, make the 3-minute demo run perfectly every time, and make the app look finished on a phone and a projector.
**Spec IDs:** all, plus non-functional requirements (PRODUCT_SPEC §5)
**Build model:** Codex, GPT-5.3-Codex, reasoning medium
**Verify model:** Claude Code, **Opus 5.5** (full security audit), then a human dry run
**Branch:** `phase-8/hardening-demo`
**Time budget:** 3 to 5 hours, finish at least 3 hours before judging

---

## Master prompt (paste into Codex)

```text
You are a senior engineer preparing a product for a live demo in front of technical judges. Priorities in order: nothing breaks on stage, no security embarrassment, then polish.

FIRST: read AGENTS.md, docs/SECURITY_MODEL.md §4, docs/PRODUCT_SPEC.md §5 and §6, docs/DEMO_SCRIPT.md, docs/ROADMAP.md. Skim the whole src/ tree.

TASK:

1. Security hardening:
   - next.config: security headers on all routes: Content-Security-Policy (default-src 'self'; script-src 'self' plus what Next.js needs, no unsafe-eval in production; img-src 'self' data: blob:; connect-src 'self' and the Supabase URL; frame-ancestors 'none'), X-Content-Type-Options nosniff, Referrer-Policy strict-origin-when-cross-origin (no-referrer on /a/*), Permissions-Policy camera=(), microphone=(), geolocation=().
   - Rate limits (in-memory, per IP and per user): /api/actions/* 10/min, /api/reports/ask 20/10min, /login attempts 10/10min, /api/imports 5/min. Return 429 with the standard error shape.
   - Uploads: verify magic bytes, not just extension (xlsx = zip signature, png, jpg, pdf, csv = text). Reject macro-enabled files (.xlsm) and files with formulas that start with external links (just strip formulas: read values only).
   - Check every route handler uses withHandler, Zod input validation and an auth check (except documented public routes). Produce a table in the report of route → auth → validation → logging.
   - Ensure no console.log of request bodies, tokens or decrypted values remains (search and remove).
   - Add `pnpm audit --prod` to CI as a non-blocking step and fix any high/critical issues that have a non-breaking fix.

2. Demo data and reset:
   - scripts/demo-reset.ts and `pnpm demo:reset`: db reset + seed + backdate freshness so the org score starts around 60 + plant payroll issues + set APPROVAL_SLA_SCALE-friendly timestamps + clear notifications. Print the demo logins and the expected numbers from docs/DEMO_SCRIPT.md at the end.
   - Ensure the demo fixtures in tests/fixtures/demo produce the numbers in docs/DEMO_SCRIPT.md; update the doc with the real numbers.
   - A hidden HR-only page /demo (only when DEMO_MODE=true) with buttons: "Run jobs now", "Fast-forward approvals 48 h" (shifts assignment timestamps back), "Open outbox". Add DEMO_MODE to .env.example and env.ts (default false).

3. End-to-end demo test (tests/e2e/demo.spec.ts) that follows docs/DEMO_SCRIPT.md step by step: import 4 files → confirm mapping → summary numbers → resolve a review item → employee leave on 360x740 viewport → delegate approves via outbox link logged out → payroll check shows 3 critical stories → manager salary attempt blocked → employee sees Blocked entry → dashboard metrics present. It must pass 3 runs in a row (use `--repeat-each=3`).

4. UX polish (no new features):
   - Consistent page headers, empty states, loading skeletons, error boundaries with a friendly message and a retry.
   - Check every page at 360 px and 1440 px; fix overflow, tap targets ≥ 44 px, focus outlines visible.
   - Large-text mode for the projector: a `?present=1` query flag that bumps the base font size and hides the dev nav.
   - Toasts for success/failure on actions.
   - Favicon and page titles per route ("Review queue · HR Trust").

5. Docs:
   - README quick start verified from a clean clone (write the exact steps you ran).
   - docs/ROADMAP.md fully ticked where true; list anything not done under "Known gaps".
   - docs/DEMO_SCRIPT.md updated with real numbers and any changed clicks.

FINISH: pnpm demo:reset, pnpm verify, pnpm test:integration, pnpm test:e2e --repeat-each=3 for demo.spec.ts, pnpm build. Report files, results, the route security table, known gaps, and anything not verified.
```

---

## Verification prompt A: security audit (paste into Claude Code, Opus 5.5)

```text
You are an external penetration tester and secure-code reviewer hired the night before a demo. Do not modify files. Find the issues that would embarrass the team if a judge found them.

Read AGENTS.md and docs/SECURITY_MODEL.md, then review the entire codebase: supabase/migrations, src/, middleware, next.config, scripts, CI.

Run pnpm demo:reset, pnpm verify, pnpm test:integration, pnpm build.

Produce:
1. A table of threats T1–T12 from docs/SECURITY_MODEL.md → control in code (file:line) → tested? (test name) → residual risk (low/medium/high).
2. Route inventory: every route handler and server action → auth required → role check → Zod validation → logging → rate limit. Flag gaps.
3. Secrets: search the repo and git history for keys, tokens, passwords; confirm .env files are ignored; confirm no secret reaches the client bundle (inspect `NEXT_PUBLIC_` usage and the built .next/static for key-like strings).
4. Top 10 findings ranked by severity with a concrete exploit description and a one-paragraph fix for each.
5. Three questions a security-minded judge is likely to ask, with the honest answer the code supports.

Report using prompts/README.md "Report format". Any high-severity finding is BLOCKING.
```

## Verification prompt B: demo dry run (do this yourself, with a teammate timing)

```text
Checklist — tick each on the demo laptop, on the venue network, with the projector:
[ ] pnpm demo:reset completes and prints the expected numbers
[ ] Every step in docs/DEMO_SCRIPT.md works by clicking (no typing URLs)
[ ] Full demo under 3:00 three times in a row
[ ] Works with Wi-Fi off and LLM_PROVIDER=mock
[ ] ?present=1 readable from the back of the room
[ ] Backup screen recording saved locally
[ ] Phone (real device) can open an outbox link and approve
[ ] Answers to the judge questions in DEMO_SCRIPT.md rehearsed by two team members
```

---

## Expected outputs

**Files**
```
next.config.* (headers), src/lib/rateLimit.ts, src/lib/ingest/fileType.ts
scripts/demo-reset.ts, src/app/(app)/demo/page.tsx
tests/e2e/demo.spec.ts
docs/DEMO_SCRIPT.md, docs/ROADMAP.md, README.md (updated)
```

**Results**
| Check | Expected |
| --- | --- |
| `pnpm test:e2e --repeat-each=3 tests/e2e/demo.spec.ts` | 3/3 pass |
| `curl -I localhost:3000/` | CSP, nosniff, frame-ancestors headers present |
| 11 rapid action-link POSTs | 11th returns 429 |
| Uploading a renamed .exe as .xlsx | rejected |
| Security audit | READY with no high-severity findings |

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md and docs/SECURITY_MODEL.md. An external security review and demo dry run found the issues below. Fix all BLOCKING issues first, each with a test where testable. Do not add features. Keep the demo flow in docs/DEMO_SCRIPT.md working; rerun tests/e2e/demo.spec.ts with --repeat-each=3 after every fix.

<paste reports here>

Report each issue → fix → test → result, and the final demo e2e result.
```

**PR title:** `chore: security hardening, demo reset and end-to-end demo test (Phase 8)`
