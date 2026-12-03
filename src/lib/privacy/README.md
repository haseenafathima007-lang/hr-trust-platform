# privacy

Visible privacy (PRV-3..PRV-6). Design support for the DPDP Act 2023, not legal advice.

- `service.ts`: Who viewed my data (access log + 30-day summary), org retention, offboarding schedule.
- `integrity.ts`: recompute the audit and access log hash chains with the admin's session.
- `purposes.ts`: data categories and why we hold them (shown on `/privacy`).
- `retention.ts`: retention settings and dates (pure).
- `labels.ts`: human labels for access log field names (pure).

The permission matrix lives in `src/lib/auth/permissions.ts`; the guard that logs denied attempts in
`src/lib/auth/guard.ts`; the offboarding job in `src/jobs/offboarding.ts`.
