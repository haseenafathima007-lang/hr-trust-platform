# Security and Threat Model

## 1. What we protect

| Asset | Examples | Classification |
| --- | --- | --- |
| Identity numbers | PAN, Aadhaar | Restricted |
| Financial | Bank account, salary | Restricted |
| Contact and personal | Phone, address, date of birth, emergency contact | Confidential |
| Work data | Department, leave, attendance | Internal |
| Logs | audit_log, access_log | Integrity-critical |

## 2. Threats, ranked by likelihood for our users

| # | Threat | Example | Control |
| --- | --- | --- | --- |
| T1 | Curious insider | Manager opens a teammate's salary | Field-level RLS, masking, reveal-with-reason, access_log, Who viewed my data |
| T2 | Leftover access after exit | Ex-employee keeps a session or link | Offboarding job revokes sessions and tokens on exit date |
| T3 | Forwarded or replayed action link | Approval link forwarded to someone else | Single-use, hashed, 72 h tokens bound to one recipient |
| T4 | UI-only permission checks | API called directly, bypassing hidden buttons | RLS on every table, server checks on every handler, RLS tests |
| T5 | Personal data sent to AI vendor | Full spreadsheet pasted into a prompt | Masked samples only; reporting sees schema only |
| T6 | Prompt injection via uploaded files | Scan contains "ignore previous instructions" | Extracted text treated as data; output validated by Zod; no tool execution |
| T7 | AI-written SQL leaks data | "List everyone's salary" | AI returns a query spec; server compiles against safe views |
| T8 | Wrong auto-merge | Two different people merged | 0.92 threshold, review queue, reversible merges, merge_log |
| T9 | Log tampering | Admin deletes an embarrassing access row | Append-only policies, hash chain, chain verification page |
| T10 | Database dump leak | Backup file exposed | App-level AES-GCM for restricted fields; key outside the database |
| T11 | Secret leakage | Keys committed to git | `.env*` ignored, secret scanning in CI, no secrets in logs |
| T12 | Common web attacks | CSRF, XSS, file upload abuse | Same-site cookies, React escaping, file type and size checks, private storage bucket |

## 3. Permission matrix

`R` read, `M` masked read (last 4 only), `RV` reveal with reason, `W` write, `—` none.

| Field group | employee (self) | manager (reports) | hr / admin | payroll |
| --- | --- | --- | --- | --- |
| Name, department, designation, location, manager | R | R | R W | R |
| Email, phone | R W | R | R W | R |
| Date of birth, gender | R | — | R W | — |
| Address, emergency contact | R W | — | R W | — |
| PAN, Aadhaar | M (change via request) | — | M RV W | M RV |
| Bank account | M (change via request) | — | M RV W | M RV |
| IFSC | R (change via request) | — | R W | R |
| Salary | — | — | M RV W | M RV |
| Leave requests | R W (own) | R + approve | R W | R |
| Attendance | R | R | R W | R |
| Own access log | R | R (own) | R (all) | R (own) |

"Self" always means the employee linked to the signed-in profile. Date of birth and gender are corrected by HR (date of birth is identity evidence for matching, ADR-007).

The matrix is encoded once as data in `src/lib/auth/permissions.ts`; a unit test reads this table and checks every cell. `src/lib/auth/guard.ts` uses it in route handlers for clear errors and to log denied attempts (PRV-3). RLS remains the enforcement.

## 4. Rules for implementers

1. Enable RLS on every table in the same migration that creates it.
2. Write at least one allow test and one deny test per role per table in `tests/integration/rls/`.
3. Decrypt only in `src/lib/crypto`, only on the server, only inside a function that also writes `access_log`.
4. Never return ciphertext to the browser.
5. Tokens: 32 random bytes, base64url. Store `sha256(token)`. Compare in constant time.
6. Rate-limit `/a/[token]` and `/api/reports/ask` per IP and per user.
7. Uploaded files: allow-list MIME types and extensions, 10 MB max, store in a private bucket, never serve directly.
8. Set security headers: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` on action pages, `Frame-Options: DENY`.
9. Session cookies `HttpOnly`, `Secure`, `SameSite=Lax`.

Implementation notes (Phase 8): headers are set for every route in `next.config.ts` (CSP with `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `no-referrer` on `/a/*`, `Permissions-Policy` denying camera, microphone and geolocation). The CSP allows `'unsafe-inline'` scripts because Next.js streams inline scripts without nonces; `'unsafe-eval'` is development only. Rate limits live in `src/lib/rate-limit.ts` (in memory). Uploads check magic bytes, refuse macro-enabled workbooks, and read cell values only.

## 5. DPDP Act 2023 alignment (India)

We are not giving legal advice. These are design choices that support compliance.

| Principle | How the product supports it |
| --- | --- |
| Notice and purpose | Each data category has a stated purpose shown on the profile page |
| Data minimization | Optional fields stay optional; reporting views exclude sensitive data |
| Right to access | Employees see their own record and their access log |
| Right to correction | Self-service edits and nudges; sensitive changes go through HR approval |
| Retention and erasure | Offboarding schedules anonymization after configured periods |
| Security safeguards | Encryption, RLS, logging, hash chains |
| Breach readiness | access_log and audit_log give the evidence trail needed to assess a breach |

## 6. Reporting a vulnerability

See the root [SECURITY.md](../SECURITY.md).
