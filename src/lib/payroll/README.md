# payroll

Pre-payroll INPUT checks and exports (PAY-1..PAY-5). We never compute PF, ESI, PT, TDS or net pay.

- `checks/`: one file per PAY-2 code, each `{ code, severity, label, run(ctx) }`; data access is the
  `PayrollData` interface so checks are unit-tested on in-memory fixtures.
- `days.ts` (working/present/paid leave/LOP days), `csv.ts` (RFC 4180 + injection guard), `period.ts`.
- `service.ts`: `runCheck`, `getCheck`, `overrideFlag`, `canExport`, `exportCsv`, backed by migration 0015. Ciphertext is read through `src/lib/audit` (service role, verified user) and decrypted in
  `src/lib/crypto/payroll.ts`; completed checks are signed there and verified before export.
