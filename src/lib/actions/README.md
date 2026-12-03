# actions

Single-use, recipient-bound action tokens (`tokens.ts`: issue, verify, consume, revoke; only the
SHA-256 hash is stored) and the no-login handlers (`handlers.ts`), switched on token purpose.
Phase 3 handles `nudge`; Phase 4 adds `approve` and `reject`. This module may use the admin client
(AGENTS.md rule 2): the verified token is the authorization.
