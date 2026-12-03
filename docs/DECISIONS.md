# Architecture Decision Records

Short records of decisions that are expensive to reverse. Add a new ADR rather than editing an accepted one.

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

## ADR-005: Auto-link requires a strong identifier or two supporting fields
Date: 2026-12-03 · Status: accepted
Context: The ING-5 score is normalised over the fields both records have. Two different people with the same common name who share one phone (a family phone), one bank account or one date of birth therefore scored 1.0 and auto-linked (SECURITY_MODEL T8), found in the Phase 2 verification.
Decision: A pair may reach the auto-link threshold only if an exact email, PAN or employee code matches, or if both phone and date of birth match. Otherwise the score is capped at 0.90, so it goes to review. Bank account is a blocking key only and never counts as identity evidence.
Consequences: Sparse rows that share only a name and one contact detail (for example "Ramesh K" and "K. Ramesh" with the same phone) now need one HR decision instead of merging silently. Demo fixture totals are unchanged.

## ADR-006: Development outbox keeps action links in plaintext
Date: 2026-12-03 · Status: accepted
Context: Phase 1's console notifier redacted `/a/<token>` links so tokens were never stored, but the demo and E2E tests need clickable nudge links in `/dev/outbox`.
Decision: When `NODE_ENV` is not `production`, the console notifier stores message text and `link_url` unredacted. In production it still redacts, and real providers (SMTP, WhatsApp) never write tokens to the database. `/dev/outbox` returns 404 in production.
Consequences: Live action tokens sit in plaintext in development databases only. Never point a non-production build at real employee data.

