# Build Playbook: Prompts, Verification and Models

This folder holds everything you paste into AI coding tools to build the product, phase by phase.

## How to use it

For each phase, in order:

1. **Branch:** `git checkout -b phase-N/<topic>`
2. **Build:** open the phase file, copy the **Master prompt** into Codex (cloud task or CLI, with this repo connected). Use the recommended model.
3. **Run it yourself:** `pnpm install && pnpm verify`, then the manual checks under **Expected outputs**.
4. **Verify with a different model:** paste the **Verification prompt** into Claude Code (or a fresh Codex task if Claude limits are used up). A second model catches what the first one is blind to.
5. **Fix:** if the report says NOT READY, paste the **Fix prompt** (bottom of each phase file) with the report into Codex.
6. **Merge:** open a pull request with the template, paste the verification report, merge, tick `docs/ROADMAP.md`.

Never start phase N+1 until phase N is merged and READY.

## Phase map

| Phase | File | Builds | Spec IDs |
| --- | --- | --- | --- |
| 0 | [00-bootstrap.md](00-bootstrap.md) | App skeleton, tooling, CI, provider stubs | — |
| 1 | [01-data-foundation.md](01-data-foundation.md) | Schema, RLS, crypto, audit logs, auth, seed | PRV-1, PRV-6 (part) |
| 2 | [02-ingestion.md](02-ingestion.md) | Upload, mapping, normalization, matching, review queue | ING-1 to ING-10 |
| 3 | [03-profiles-freshness.md](03-profiles-freshness.md) | Profiles, masking, reveal, change requests, freshness, nudges | FRS-1 to FRS-6, PRV-2 |
| 4 | [04-approvals.md](04-approvals.md) | Leave, policy rules, delegation, action links, escalation | APR-1 to APR-8 |
| 5 | [05-payroll-check.md](05-payroll-check.md) | Pre-payroll checks, overrides, exports | PAY-1 to PAY-5 |
| 6 | [06-privacy.md](06-privacy.md) | Who viewed my data, denied logging, offboarding, log integrity | PRV-3 to PRV-6 |
| 7 | [07-reports-dashboard.md](07-reports-dashboard.md) | Query specs, AI questions, presets, dashboards | RPT-1 to RPT-5, DSH-1 to DSH-3 |
| 8 | [08-hardening-demo.md](08-hardening-demo.md) | Security hardening, demo data, end-to-end test, polish | All |

Extra prompts: [99-utility-prompts.md](99-utility-prompts.md) (security audit, debugging, UI polish, pitch prep).

## Model recommendations

You have **ChatGPT Pro** (Codex) and **Claude Pro** (Claude Code). Rule of thumb: **build in Codex, verify in Claude Code.** Building and checking with different models catches more mistakes than self-review.

| Phase | Build in Codex | Reasoning effort | Verify in Claude Code | Why |
| --- | --- | --- | --- | --- |
| 0 Bootstrap | GPT-5.3-Codex | medium | Sonnet 5.5 | Routine scaffolding |
| 1 Data foundation | **GPT-5.5** | high | **Opus 5.5** | RLS and crypto mistakes are silent and costly |
| 2 Ingestion | **GPT-5.5** | high | Sonnet 5.5 | Matching algorithms and edge cases need deep reasoning |
| 3 Profiles and freshness | GPT-5.3-Codex | medium | Sonnet 5.5 | Mostly UI plus clear scoring rules |
| 4 Approvals | GPT-5.3-Codex | high | **Opus 5.5** | State machine and token security |
| 5 Payroll check | GPT-5.3-Codex | medium | Sonnet 5.5 | Well-defined rules with tests |
| 6 Privacy | GPT-5.3-Codex | high | **Opus 5.5** | Logging completeness and offboarding are security-critical |
| 7 Reports and dashboard | **GPT-5.5** | medium | Sonnet 5.5 | Prompt design and compiler safety |
| 8 Hardening and demo | GPT-5.3-Codex | medium | **Opus 5.5** | Full security audit before judges see it |
| Quick fixes, small UI tweaks | GPT-5.3-Codex-Spark | low | — | Fast and cheap on limits |

Notes on limits and availability:

- **ChatGPT Pro** gives much higher Codex usage than Plus, so do the heavy building there. Model names in Codex change often; if a model above is missing, pick the newest general model (GPT-5.x) for phases marked bold and the newest `-Codex` model for the rest.
- **Claude Pro** shares one usage limit between the Claude app and Claude Code, with a 5-hour window and a weekly cap. Save Opus for the four bold verification passes and use Sonnet for the rest. Check `/model` in Claude Code to see what your plan offers.
- If Claude limits run out mid-hackathon, verify in a **fresh** Codex task with GPT-5.5 instead. A fresh task has no memory of building the code, which is the point.

## Report format (all verification prompts use this)

```
## Verification report: Phase N
Verdict: READY | NOT READY

| # | Check | Result | Evidence (file:line, command output) |
|---|-------|--------|--------------------------------------|

### Blocking issues (must fix before merge)
1. ...

### Non-blocking issues
1. ...

### Not verified (and why)
1. ...
```

## Tips that save hours

- **Paste the whole master prompt.** They are long on purpose: vague prompts produce plausible but wrong code.
- **One phase per Codex task.** Long mixed tasks drift.
- **Keep AGENTS.md current.** Every agent reads it; one line there saves repeating it in every prompt.
- **Docker needed for Phase 1+ integration tests.** Codex cloud environments may not run Docker. If so, run integration tests locally and paste failures back with the fix prompt.
- **Never paste `.env.local` or real data** into any tool.
