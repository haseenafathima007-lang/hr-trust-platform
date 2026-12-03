# Utility Prompts

Reusable prompts for situations that come up in any phase.

---

## 1. Debug a failing test or error (Codex, GPT-5.3-Codex)

```text
Read AGENTS.md. A test or command is failing. Find the root cause before changing anything.

Command: <e.g. pnpm test:integration tests/integration/approvals.test.ts>
Output:
<paste the full error output>

Steps:
1. Reproduce it and explain the root cause in 2–3 sentences with file:line.
2. Say whether the code or the test is wrong, judged against docs/PRODUCT_SPEC.md and docs/DATA_MODEL.md.
3. Make the smallest fix. Do not weaken RLS, validation or tests to make it pass.
4. Run the failing command and pnpm verify. Report cause → fix → results.
```

## 2. Quick change (Codex, GPT-5.3-Codex-Spark)

```text
Read AGENTS.md. Make this small change only: <describe>. Touch the fewest files possible, keep existing tests passing, add a test if behaviour changes. Run pnpm verify and report the diff summary.
```

## 3. Second opinion on a design choice (Claude, Opus 5.5 or Sonnet 5.5, in the Claude app or Claude Code)

```text
Read AGENTS.md and docs/ARCHITECTURE.md. We need to decide: <question>. Options we see: <A>, <B>. Constraints: hackathon timeline (<hours left>), security model in docs/SECURITY_MODEL.md, demo in docs/DEMO_SCRIPT.md.
Give a recommendation with the trade-offs, the risk of each option on demo day, and the ADR text to add to docs/DECISIONS.md if we accept it.
```

## 4. Code review of a pull request (Claude Code, Sonnet 5.5)

```text
Review the changes on this branch against main (git diff main...HEAD). Do not modify files.
Read AGENTS.md first. Check: spec IDs claimed in the PR are actually met; tests cover new logic; RLS and access_log rules followed; no secrets or real data; no service-role misuse (AGENTS.md rule 2); no AI output executed; docs updated.
Output: summary, then findings ranked by severity with file:line and a suggested fix, then verdict APPROVE or REQUEST CHANGES.
```

## 5. UI polish pass on one page (Claude Code, Sonnet 5.5, or Codex GPT-5.3-Codex)

```text
Read AGENTS.md. Improve the visual quality and usability of <route> without changing behaviour or data flow.
Goals: clear hierarchy (one primary action), consistent spacing scale, readable at 360 px and on a projector, accessible (labels, focus, contrast, not colour-only status), empty/loading/error states.
Use Tailwind only, no new UI libraries. Show before/after screenshots via Playwright at 360x740 and 1440x900. Run pnpm verify.
```

## 6. Generate more realistic fake data (Codex, GPT-5.3-Codex)

```text
Read AGENTS.md rule 7. Extend scripts/make-fixtures.ts to generate <N> more fictional employees with Indian names across regions (including some Devanagari and Tamil script names in a separate column variant), @example.com emails, +91 90000 xxxxx phones, PAN-shaped but fictional values. Keep the planted duplicates and conflicts deterministic (seeded random). Do not change totals expected in docs/DEMO_SCRIPT.md unless you update the doc.
```

## 7. Pitch and judge Q&A prep (Claude app, Opus 5.5)

```text
Here is our README, product spec and demo script: <paste docs/PRODUCT_SPEC.md §1–2, README, docs/DEMO_SCRIPT.md>.
Act as a panel of three hackathon judges: a technical judge, an HR practitioner, and an investor. Each asks the 5 hardest questions they would ask. Then give us the strongest honest answer for each, grounded only in what the product actually does. Flag any claim in our materials we cannot back up.
```

## 8. Recover from a drifted or messy agent run (Codex, GPT-5.5)

```text
Read AGENTS.md and docs/ROADMAP.md. The last agent run went off track. Compare the current branch to main (git diff main...HEAD) against the master prompt in prompts/<phase file>.
List: what was requested and done correctly, what was requested and missing, what was done but not requested. Propose a plan to reach the phase's expected outputs with the least rework. Do not change code until I confirm the plan.
```
