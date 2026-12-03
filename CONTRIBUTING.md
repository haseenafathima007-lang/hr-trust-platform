# Contributing

## Branches

- `main` is always demo-ready. Never push directly to it.
- Branch names: `phase-N/short-topic` (for example `phase-2/review-queue`) or `fix/short-topic`.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(ingest): add jaro-winkler name matching
fix(approvals): invalidate old tokens on escalation
test(rls): deny manager access to employee_sensitive
docs: update DATA_MODEL for change_requests
```

## Pull requests

1. Run `pnpm verify` locally. It must pass.
2. Fill in the pull request template, including the spec IDs (for example `ING-5`) you implemented.
3. Paste the verification prompt output for the phase if the PR closes a phase.
4. At least one teammate reviews. For security-related changes (RLS, crypto, tokens, logs), a second reviewer or an AI review with the Phase 8 security prompt.

## Working with AI agents

- Agents follow [AGENTS.md](AGENTS.md). Keep it current.
- Build with one model, verify with another (see [prompts/README.md](prompts/README.md)).
- Never paste real employee data, secrets or `.env` contents into any AI tool.
- Review every AI-generated migration and RLS policy line by line.

## Code style

- TypeScript strict. Prettier formats, ESLint lints. Do not disable rules without a comment.
- Business logic in `src/lib`, with tests. Thin routes and pages.
- Name things for what they are: `computeRecordFreshness`, not `calc2`.
