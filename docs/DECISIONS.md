# Architecture Decision Records

Short records of decisions that are expensive to reverse. Add a new ADR rather than editing an accepted one.

Numbering note: ADR-007 and ADR-008 were first committed as a second "ADR-005" and "ADR-006" and were renumbered in Phase 4; ADR-005 and ADR-006 refer to the originals above them.

Template:

```
## ADR-NNN: Title
Date: YYYY-MM-DD · Status: proposed | accepted | superseded by ADR-NNN
Context: what forces the decision
Decision: what we chose
Consequences: what gets easier, what gets harder
```

---

## ADR-001: Supabase with row-level security as the permission layer
Date: 2026-12-03 · Status: accepted
Context: The main data risk is insiders seeing fields they should not. UI-only checks are easy to bypass.
Decision: Enforce field and row access in Postgres RLS. Split restricted fields into `employee_sensitive`.
Consequences: Strong, testable guarantees. Every table needs RLS tests. Some queries become more complex.

## ADR-002: Application-level encryption for restricted fields
Date: 2026-12-03 · Status: accepted
Context: A database dump or a misconfigured policy must not expose PAN, Aadhaar, bank or salary.
Decision: AES-256-GCM in `src/lib/crypto` with the key in an environment variable. Store `*_last4` for display and an HMAC for duplicate checks.
Consequences: Restricted fields cannot be searched or sorted in SQL. Key rotation needs a re-encryption script.

## ADR-003: AI produces query specs, never SQL
Date: 2026-12-03 · Status: accepted
Context: AI-written SQL can leak data or be manipulated by prompt injection.
Decision: The model returns a Zod-validated JSON spec. The server compiles it into parameterized SQL against reporting views.
Consequences: Fewer question types are answerable. Much lower risk, and fully testable.

## ADR-004: Validate payroll inputs, do not compute payroll
Date: 2026-12-03 · Status: accepted
Context: Statutory calculations carry legal liability and are well served by existing tools.
Decision: Check and export inputs only.
Consequences: Clear scope and an integration story. We cannot claim "end-to-end payroll".

## ADR-005: Provider interfaces with deterministic mocks
Date: 2026-12-03 · Status: accepted
Context: Hackathon networks fail and AI output varies.
Decision: `LLM_PROVIDER` and `NOTIFY_PROVIDER` select adapters. `mock` and `console` are the defaults for local and test.
Consequences: Demo works offline. Real-provider behaviour must be checked separately before the demo.

## ADR-006: Single-use hashed action tokens for no-login actions
Date: 2026-12-03 · Status: accepted
Context: Frontline staff and busy managers need to act from a phone without logging in.
Decision: 32-byte random tokens, stored as SHA-256 hashes, single-use, 72-hour expiry, bound to one recipient.
Consequences: Links can be forwarded but not reused; recipient binding limits damage. Revocation is a simple update.

## ADR-007: Auto-link requires a strong identifier or two supporting fields
Date: 2026-12-03 · Status: accepted
Context: The ING-5 score is normalised over the fields both records have. Two different people with the same common name who share one phone (a family phone), one bank account or one date of birth therefore scored 1.0 and auto-linked (SECURITY_MODEL T8), found in the Phase 2 verification.
Decision: A pair may reach the auto-link threshold only if an exact email, PAN or employee code matches, or if both phone and date of birth match. Otherwise the score is capped at 0.90, so it goes to review. Bank account is a blocking key only and never counts as identity evidence.
Consequences: Sparse rows that share only a name and one contact detail (for example "Ramesh K" and "K. Ramesh" with the same phone) now need one HR decision instead of merging silently. Demo fixture totals are unchanged.

## ADR-008: Development outbox keeps action links in plaintext
Date: 2026-12-03 · Status: accepted
Context: Phase 1's console notifier redacted `/a/<token>` links so tokens were never stored, but the demo and E2E tests need clickable nudge links in `/dev/outbox`.
Decision: When `NODE_ENV` is not `production`, the console notifier stores message text and `link_url` unredacted. In production it still redacts, and real providers (SMTP, WhatsApp) never write tokens to the database. `/dev/outbox` returns 404 in production.
Consequences: Live action tokens sit in plaintext in development databases only. Never point a non-production build at real employee data.

## ADR-009: Approval reminders carry no action links
Date: 2026-12-03 · Status: accepted
Context: APR-5 reminders were specified to resend the same approve and reject links, but only each token's SHA-256 hash is stored (AGENTS.md rule 6), so the original links cannot be rebuilt.
Decision: A reminder tells the approver the request is still waiting and points to the links in the original message (still valid until escalation or 72 h) and to the signed-in `/leave/team` page. Tokens are reissued only on escalation, which also revokes the old pair.
Consequences: No token is ever stored in recoverable form. An approver who lost the original message decides from `/leave/team`.

## ADR-010: Leave decisions are made in the database, not trusted from the caller
Date: 2026-12-03 · Status: accepted
Context: Employees may insert only their own submitted requests (0005) and cannot update requests, balances or attendance. A user-callable function that accepted "auto-approved" or a chosen approver from the app could be called directly with forged values.
Decision: `submit_leave`, `decide_leave`, `cancel_leave` and the service-role `decide_leave_as`, `escalate_leave` and `remind_leave` (migration 0014) derive the actor from the session or the verified token, and compute working days, rule matches and routing themselves. `src/lib/approvals` mirrors the logic in TypeScript for previews and tests; an integration test checks working days, rule matching and routing agree on a grid of inputs.
Consequences: Two implementations to keep in step, guarded by the parity test. Each decision, with its balance deduction, attendance rows and token revocation, is one transaction. The 0005 direct-write policies on `leave_requests` (hr/admin insert, update, delete; employee self-insert) are dropped, and a trigger refuses any status change outside the transition table, so no role can skip the effects or the audit. `policy_rules.rule` is validated in the database by `policy_rule_valid()` (mirrors the Zod schema), and rule matching skips invalid rules.

