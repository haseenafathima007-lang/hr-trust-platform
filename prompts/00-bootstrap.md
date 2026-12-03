# Phase 0: Repository bootstrap

**Goal:** a running Next.js app with all tooling, CI passing, and stubbed provider interfaces, so later phases only add features.
**Build model:** Codex, GPT-5.3-Codex, reasoning medium
**Verify model:** Claude Code, Sonnet 5.5
**Branch:** `phase-0/bootstrap`
**Time budget:** 1 to 2 hours

---

## Master prompt (paste into Codex)

```text
You are a senior full-stack engineer setting up the foundation of a hackathon product. Work carefully; later phases depend on this structure.

FIRST: read AGENTS.md, README.md, docs/ARCHITECTURE.md and docs/PRODUCT_SPEC.md completely. Follow AGENTS.md rules exactly.

TASK: Bootstrap the application in the repository root (do not create a nested folder). Keep all existing docs and files.

1. Create a Next.js app (latest stable, App Router, TypeScript, Tailwind CSS, ESLint, src/ directory, import alias "@/*"). Use pnpm.
   - tsconfig: "strict": true, "noUncheckedIndexedAccess": true.
   - Node engine >= 20 in package.json. Add "packageManager" field for pnpm 9.

2. Tooling:
   - Prettier with prettier-plugin-tailwindcss. Add .prettierrc and .prettierignore.
   - ESLint: extend next/core-web-vitals and typescript rules. Add a rule (no-restricted-imports, using overrides/files patterns) that forbids importing "@/lib/db/admin" (and relative paths to it) from every file EXCEPT: src/jobs/**, src/app/api/cron/**, src/lib/audit/**, src/lib/notify/**, src/lib/actions/**, src/lib/db/admin.ts itself, scripts/** and tests/integration/**. Comment why (AGENTS.md rule 2). Add tests/fixtures/lint/ with one file that violates the rule and a unit test that runs ESLint programmatically on it and expects an error.
   - Vitest with tests in tests/unit and tests/integration, path alias support, coverage via v8.
   - Playwright with tests in tests/e2e, one smoke test that loads "/" and checks the page title.
   - package.json scripts exactly:
     dev, build, start, lint, typecheck ("tsc --noEmit"), test ("vitest run"), test:watch, test:e2e ("playwright test"),
     db:start ("supabase start"), db:stop, db:reset ("supabase db reset"), db:types ("supabase gen types typescript --local > src/lib/db/types.ts"),
     jobs:run ("tsx src/jobs/run-all.ts"), verify ("pnpm lint && pnpm typecheck && pnpm test"), format.
   - Dev dependencies to add: vitest, @vitest/coverage-v8, @playwright/test, prettier, prettier-plugin-tailwindcss, tsx, supabase (CLI).
   - Runtime dependencies to add now: zod, @supabase/supabase-js, @supabase/ssr.

3. Folder skeleton exactly as in AGENTS.md section 4. Put a short index.ts or README.md in each src/lib/* folder stating its responsibility so the folders exist in git.

4. Environment:
   - src/lib/env.ts: parse process.env with Zod, separating server-only and public variables, matching .env.example exactly. Export typed `env` (server) and `publicEnv`. Server env must throw a clear error listing missing variables, but only when accessed (lazy), so `next build` works without secrets. In test mode (NODE_ENV=test) supply safe defaults for LLM_PROVIDER=mock and NOTIFY_PROVIDER=console.

5. Provider interfaces (stubs with working mocks):
   - src/lib/ai/provider.ts: interface LlmProvider { completeJson<T>(args: { system: string; user: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<T> }. Behaviour: call adapter, parse with schema, on failure retry once with the validation error appended, then throw LlmOutputError.
   - src/lib/ai/mock.ts: deterministic adapter. It accepts a registry of handlers keyed by a `task` string that callers pass in args (add optional `task: string` to args). Unknown task throws. Export `registerMockHandler` for tests.
   - src/lib/ai/openai.ts and src/lib/ai/anthropic.ts: adapters using fetch against the official HTTP APIs (no SDK needed), model names from env (OPENAI_MODEL, ANTHROPIC_MODEL), request JSON output. Mark clearly "not called in tests".
   - src/lib/ai/index.ts: getLlm() picks adapter from env.LLM_PROVIDER.
   - src/lib/notify/provider.ts: interface Notifier { send(msg: { orgId: string; recipientEmployeeId: string; channel: 'email'|'whatsapp'|'sms'|'console'; subject: string; body: string; linkUrl?: string }): Promise<{ providerRef: string }> }.
   - src/lib/notify/console.ts: for now store messages in an in-memory array and console.log them (Phase 1 will switch it to the notifications table). Export getOutbox() for tests.
   - src/lib/notify/smtp.ts and whatsapp.ts: stubs that throw NotImplementedError with a clear message.
   - src/lib/notify/index.ts: getNotifier() from env.NOTIFY_PROVIDER.

6. Error and response helpers:
   - src/lib/http.ts: `ok(data, status=200)`, `fail(code, message, status, details?)` returning NextResponse with the error shape in docs/API.md. Export an AppError class with code and status, and `withHandler(fn)` wrapper that catches AppError and ZodError (-> 422 VALIDATION_FAILED with details) and unknown errors (-> 500 INTERNAL, logs server-side without leaking details).

7. Route: GET /api/health returns { status: "ok", version: <package.json version>, db: "unknown" } for now.

8. UI:
   - Root layout with a simple, clean shell: app name "HR Trust", mobile-first, system font stack, accessible colours. A landing page at "/" with the product one-liner and a "Sign in" button (link to /login, page can be a placeholder saying "Coming in Phase 1").
   - Do not build feature pages yet.

9. Jobs skeleton: src/jobs/run-all.ts that imports and runs (sequentially) placeholder functions escalations(), freshness(), offboarding() from src/jobs/*.ts, each currently logging "not implemented (Phase N)".

10. Tests (all must pass):
   - tests/unit/http.test.ts: withHandler maps AppError, ZodError, unknown error correctly.
   - tests/unit/ai-provider.test.ts: mock adapter returns parsed output; invalid output triggers exactly one retry then LlmOutputError.
   - tests/unit/env.test.ts: missing required server var throws a helpful message on access; test defaults work.
   - tests/unit/notify.test.ts: console notifier stores and returns messages.
   - tests/e2e/smoke.spec.ts as above.

11. Update README.md Quick start only if commands differ from what you built. Tick Phase 0 items in docs/ROADMAP.md that you completed.

CONSTRAINTS:
- Do not create Supabase migrations yet (Phase 1). You may run `supabase init` to create supabase/config.toml; keep defaults.
- No extra UI libraries (no component kits) in this phase.
- Do not commit .env.local.

FINISH by running `pnpm install`, `pnpm verify`, and `pnpm build`. Report:
1. Files created or changed (grouped by folder)
2. Each command and whether it passed (paste the last lines of output)
3. Anything you could not run and why
4. Decisions you made where the docs were silent
```

---

## Verification prompt (paste into Claude Code, Sonnet 5.5)

```text
You are a strict reviewer. Do not modify any files. Verify that Phase 0 (bootstrap) of this repository is complete and correct.

Read AGENTS.md and prompts/00-bootstrap.md (the master prompt shows what was requested).

Run these and record exact results:
1. pnpm install
2. pnpm lint
3. pnpm typecheck
4. pnpm test
5. pnpm build
6. pnpm test:e2e (if browsers are unavailable, say so)

Then check each item and cite file:line evidence:
A. tsconfig has strict and noUncheckedIndexedAccess.
B. package.json has every script named in the master prompt, with the exact names.
C. Folder skeleton matches AGENTS.md section 4.
D. src/lib/env.ts covers every variable in .env.example, is lazy for server vars, and never exposes server vars to client code (search for imports of env.ts from client components).
E. ESLint forbids importing @/lib/db/admin outside the allow-list in AGENTS.md rule 2. Prove it: describe the rule and point to the lint-fixture test that demonstrates it.
F. LLM provider retries exactly once on schema failure, then throws LlmOutputError. Point to the test.
G. Mock adapter is deterministic and used when LLM_PROVIDER=mock.
H. withHandler error mapping matches the error shape in docs/API.md.
I. GET /api/health returns the documented shape.
J. No secrets or real personal data committed (search for keys, emails other than example.com, phone numbers).
K. No dependencies added beyond those listed in the master prompt (list any extras and judge whether justified).
L. CI workflow will run pnpm verify now that package.json exists.

Report using the format in prompts/README.md "Report format": verdict READY or NOT READY, a table of checks with evidence, blocking issues, non-blocking issues, and anything not verified.
```

---

## Expected outputs

**Files**
```
package.json, pnpm-lock.yaml, tsconfig.json, next.config.*, postcss/tailwind config,
.prettierrc, .prettierignore, eslint config, vitest.config.ts, playwright.config.ts,
supabase/config.toml
src/app/layout.tsx, src/app/page.tsx, src/app/login/page.tsx (placeholder), src/app/api/health/route.ts
src/lib/env.ts, src/lib/http.ts
src/lib/ai/{provider,mock,openai,anthropic,index}.ts
src/lib/notify/{provider,console,smtp,whatsapp,index}.ts
src/lib/{db,auth,crypto,audit,ingest,freshness,approvals,payroll,reports}/ (placeholder index)
src/jobs/{run-all,escalations,freshness,offboarding}.ts
tests/unit/{http,ai-provider,env,notify}.test.ts, tests/e2e/smoke.spec.ts
```

**Commands**
| Command | Expected result |
| --- | --- |
| `pnpm verify` | lint clean, typecheck clean, about 10 to 15 unit tests pass |
| `pnpm build` | succeeds with no env file present |
| `pnpm dev` then open `/` | landing page with "HR Trust" and Sign in button |
| `curl localhost:3000/api/health` | `{"status":"ok","version":"0.1.0","db":"unknown"}` |
| `pnpm jobs:run` | three "not implemented" lines |

**Manual check:** open the landing page at 360 px width in browser dev tools; nothing overflows.

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md. A reviewer checked Phase 0 and found problems. Fix every BLOCKING issue below, and the non-blocking ones if each takes under 10 minutes. Do not start any later phase. Do not change behaviour that the report marks as passing.

<paste verification report here>

After fixing, run pnpm verify and pnpm build, and report: each issue → what you changed (file:line) → command results.
```

**PR title:** `chore: bootstrap app, tooling, CI and provider interfaces (Phase 0)`
