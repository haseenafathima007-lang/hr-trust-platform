# approvals

Leave approvals (APR-1..APR-8). Pure logic with unit tests: `working-days.ts`, `state-machine.ts`,
`rules.ts` (policy JSON schema + evaluation), `routing.ts`, `sla.ts`, `metrics.ts`, `format.ts`.
`service.ts` calls the database functions in migration 0014, which are authoritative (ADR-010).
Approval links are issued and handled by `src/lib/actions` (`leave.ts`, `handlers.ts`); the
reminder/escalation job is `src/jobs/escalations.ts`.
