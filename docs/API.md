# API Reference

Route handlers under `src/app/api`. All requests and responses are JSON unless noted. All inputs are validated with Zod. Errors use one shape:

```json
{ "error": { "code": "FORBIDDEN", "message": "Human readable text" } }
```

Error codes: `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `VALIDATION_FAILED` (422, includes `details`), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL` (500).

Rate limits (in memory, per server process; 429 `RATE_LIMITED`): `POST /api/actions/*` 10 per minute per IP and per link; `GET /a/*` 60 per minute per IP and per link; `POST /api/reports/ask` 20 per 10 minutes per user and per IP; `POST /api/imports` 5 per minute per user and per IP; sign-in 10 failed attempts per 10 minutes per IP and per email (successful sign-ins are not counted). Per-IP keys apply only with `TRUST_PROXY=true` (a proxy that overwrites `X-Forwarded-For`/`X-Real-IP`); otherwise client-sent headers are ignored, the per-user, per-email and per-link keys apply, and failed sign-ins are also capped at 100 per 10 minutes across all accounts.

Every route handler is wrapped in `withHandler` (typed JSON errors, no stack traces). Public routes: `/api/health`, `/api/actions/:token` (token-authorized), `/api/cron/*` (`Bearer $CRON_SECRET`).

Roles in brackets are the minimum required. RLS still applies.

## Health
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | none | `{ status: "ok", db: "ok", version } on successful database ping. HTTP 503 with status and db set to "error" when unavailable.` |

## Ingestion
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/api/imports` | hr | Create batch. Multipart files. Returns `{ batchId }` |
| GET | `/api/imports/:batchId` | hr | Batch with status, stats, files |
| GET | `/api/imports/:batchId/mapping` | hr | Proposed mapping `{ fileId: { header: canonicalField | null } }` and `source: "ai" | "rules"` |
| PUT | `/api/imports/:batchId/mapping` | hr | Confirm or edit mapping, then start processing |
| GET | `/api/imports/:batchId/rows?status=` | hr | Paged rows |
| GET | `/api/review?status=open` | hr | Review items with masked conflicts |
| POST | `/api/review/:itemId/resolve` | hr | Body `{ resolution: "linked"|"created"|"discarded", fieldChoices?: { field: "existing"|"incoming" } }` |
| POST | `/api/merges/:mergeId/undo` | hr | Reverse a merge |

Ingestion notes: roles hr and admin. `POST /api/imports` takes multipart field `files` (repeatable; `.xlsx .csv .pdf .png .jpg`, ≤ 10 MB each, ≤ 20 files, content checked against the extension by magic bytes; macro-enabled or legacy Excel files, including a `.xlsm` renamed to `.xlsx`, are refused with code `macro_enabled`; workbooks are read as cached values only, never formulas); rejections return 422 with `details: [{ index, code, message }]`. `GET .../mapping` also returns `files: [{ fileId, fileName, source, headers, sample }]` (sample masked by `maskSample`) and `scanFiles`. `PUT .../mapping` body `{ mapping: { fileId: { header: field | null } } }`, returns `{ batchId, stats }`; 409 if the batch was already processed. `GET /api/review` also accepts `batchId`; each item's `conflicts` lists `{ field, existingSource, incomingSource }` only, with no values. Values appear on the item page, and reading them is written to the subject's access log. Undo returns 409 when the merge is not the employee's newest change or was a `create`. Stats: `{ rows_read, created, auto_linked, in_review, discarded, errors, duration_ms, open_review }`.

## Employees
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/employees?query=&department=&status=` | manager | List visible employees |
| GET | `/api/employees/:id` | employee | Profile with masked sensitive fields and provenance |
| PATCH | `/api/employees/:id` | employee | Non-sensitive self edits, or any edit by hr |
| POST | `/api/employees/:id/reveal` | hr, payroll | Body `{ field, reason }` (reason ≥ 10 chars). Returns `{ value }` once |
| POST | `/api/employees/:id/change-requests` | employee (self) | Sensitive change request |
| POST | `/api/change-requests/:id/decide` | hr | `{ decision: "approved"|"rejected" }` |
| GET | `/api/employees/:id/access-log` | employee (self), hr | Who viewed my data |
| POST | `/api/employees/:id/offboard` | hr | `{ exitDate }` |

## Freshness
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/freshness/summary` | hr | Org score, distribution, stalest 20 records |
| POST | `/api/freshness/nudge` | hr | Body `{ employeeIds, force? }`. Send nudges now; `force` skips the 7-day limit and is audit-logged |

Employees notes: `GET /api/employees/:id` returns 404 (not 403) when the caller may not see the record (the attempt is logged as `denied`, with no subject when the id is unknown) and sections `Work`, `Contact`, `Identity and Bank` filtered by role; sensitive values are `XXXX-XXXX-1234` only. `reveal` accepts `pan`, `aadhaar`, `bank_account`; every attempt is written to `access_log` (denied attempts return 403 after logging). `reveal` also accepts `gross` (hr, admin, payroll).

Access log: `GET /api/employees/:id/access-log?filter=all|reveal|export|denied&before=&limit=` (self, hr, admin; others 403 after logging) returns `{ entries: [{ id, when, actorName, actorRole, field, fieldName, action, reason }], summary: { views, reveals, exports, denied }, nextBefore }`. Newest first; pass `nextBefore` as `before` for the next page. `summary` covers the last 30 days. `actorName` is "System" for jobs; `actorRole` is the actor's current role. `Cache-Control: no-store`.

Offboard: `POST /api/employees/:id/offboard { exitDate: "YYYY-MM-DD" }` (hr, admin) returns `{ employeeId, exitDate, anonymizeAfter, payrollRetainUntil, retention }`. 422 for an invalid date, an exit before the joining date, or yourself; 409 once access has been revoked. Changing the date before then reschedules.

Permission guard (PRV-3): these routes check `src/lib/auth/permissions.ts` (SECURITY_MODEL §3) and write an `access_log` `denied` row before refusing: employee profile GET and PATCH (others' records), reveal, change requests and their decisions, access log, offboard, payroll export, and every ingestion and review route.

## Leave and approvals
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/api/leave` | employee | Submit request. Returns request with status |
| GET | `/api/leave?scope=mine|team|all` | employee | List |
| GET | `/api/leave/:id` | employee | Request with timeline |
| POST | `/api/leave/:id/decide` | manager | `{ decision, note? }` from signed-in UI |
| POST | `/api/leave/:id/cancel` | employee (own) | Cancel before decision |
| GET, POST | `/api/policies` | hr | List or create rules |
| GET, POST | `/api/delegations` | manager | List or create |
| PATCH | `/api/policies/:id` | hr | `{ active }` toggle a rule |
| POST | `/api/cron/escalations` | `Bearer $CRON_SECRET` | see Cron |

Leave notes: `POST /api/leave` body `{ leaveType: "CL"|"SL"|"EL"|"LOP", startDate, endDate, reason? }` returns `{ id, status: "auto_approved"|"pending", days, via? }`; 409 for overlapping requests or no approver, 422 for invalid dates. `decide` returns 409 `Insufficient leave balance` (except LOP) or when the request is already decided; 403 for anyone but the current approver or hr/admin, and always for the requester. Approval links: an `approve` token accepts `{ choice: "approve" }` or `{ choice: "reject", note }`; a `reject` token accepts only reject. Reminders carry no links (ADR-009). `leave_requests` has no direct write access for any role; every change goes through these routes (ADR-010). Policy rules are validated in the database as well, so a malformed rule cannot be saved.

## Action links (no login)
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/a/:token` | Page showing the action (approve/reject leave, confirm field) |
| POST | `/api/actions/:token` | Body `{ choice, note?, newValue? }`. Validates hash, expiry, recipient, unused; applies; marks used |

Action notes: viewing `/a/:token` never consumes the link. The development outbox (`/dev/outbox`, non-production only) shows HR and admins every message and everyone else only their own, because a link acts as its recipient. A link stops working (410) once its recipient has left (exited or disabled login), even if it was issued after the exit. Nudge choices are `confirm` and `update`; updates to PAN, Aadhaar, bank account or IFSC create a change request. Errors: 404 invalid, 410 expired or revoked, 409 already used, 422 validation, 429 rate limited. Both paths send `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex` and `Cache-Control: no-store`. `POST /api/cron/freshness` returns `{ scanned, nudged }`.

## Payroll inputs
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/api/payroll/checks` | payroll | `{ period: "YYYY-MM" }` runs a check |
| GET | `/api/payroll/checks/:id` | payroll | Stats and flags |
| POST | `/api/payroll/flags/:id/override` | hr | `{ reason }` |
| GET | `/api/payroll/checks/:id/export?format=generic|tally` | payroll | CSV download, blocked if open critical flags |

Payroll notes: roles payroll, hr and admin (manager and employee get 403). `POST /api/payroll/checks` returns `{ id, period, stats }`; each run is a new check. `GET /api/payroll/checks` lists history. Export returns 409 with the number of blocking critical issues, or when the check's server signature does not verify; it responds with `Content-Disposition: attachment` and `Cache-Control: no-store`. Day columns: `working_days` = weekdays minus holidays within the employee's active span; `present_days` counts `present` (half day = 0.5); `paid_leave_days` = approved non-LOP leave; `lop_days` = approved LOP leave plus `absent` working days without approved leave. Tally `Attendance Days` = present + paid leave. Cells that start with `=`, `+`, `-`, `@` or a tab get a leading apostrophe (CSV injection guard).

Generic CSV columns: `employee_code, full_name, department, date_of_joining, date_of_exit, working_days, present_days, paid_leave_days, lop_days, monthly_gross, bank_account, ifsc, pan`.
Tally CSV columns: `Employee Name, Employee Code, Department, Attendance Days, LOP Days, Gross, Bank A/c No, IFSC`.
Exports decrypt bank account, PAN and gross on the server, write one `access_log` row per employee with action `export`, and are never cached.

## Reports
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/reports/presets` | employee | Preset questions for the caller's role |
| POST | `/api/reports/ask` | employee | `{ question }` → `{ spec, result, chart }` or `{ refused: true, reason }` |
| POST | `/api/reports/run` | employee | `{ presetId }` runs one of the caller's presets without the model |

Reports notes: `question` is 3 to 300 characters; 20 questions per user per 10 minutes (429 `RATE_LIMITED`; in-memory per server process). A successful answer is `{ refused: false, question, spec, description, chart, result: { columns, rows: [{ groups, bucket, value }] }, source: "model"|"fallback"|"preset" }`; `description` states the spec in plain words. A refusal is `{ refused: true, category, reason }` and writes an `access_log` `denied` row with `field_name` `report:<category>` (`salary`, `identity`, `bank`, `address`, `date_of_birth`, `phone`, `other`) and no subject. Every question is stored in `report_queries` with its spec (null when refused) and `allowed`. Specs run through `run_report()` with the caller's session, so RLS limits the rows (RPT-2). Presets: `{ presets: [{ id, label, spec, description }] }`, 6 to 8 per role.

## Dashboard
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/dashboard` | employee | Role-specific widgets (see PRODUCT_SPEC §4.7) |

Dashboard notes: hr/admin get `{ kind: "staff", headcount, freshnessScore, pendingApprovals, medianApprovalMinutes, autoApprovedPct, decidedLast30, openReview, deniedLast30, payroll: { id, period, criticalIssues, warning, openIssues, ready } | null }`. Managers get `{ kind: "manager", pending, away, self }`, payroll `{ kind: "payroll", check, nextPeriod, self }`, employees `{ kind: "employee", balances, pending, nudges }`. `/home` renders the same data as tiles.

## Admin
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/api/admin/log-integrity` | admin | `{ auditLog: { ok, firstBrokenId, entries }, accessLog: { ok, firstBrokenId, entries }, checkedAt }`, recomputed in TypeScript with the admin's session |
| PATCH | `/api/admin/users/:id/role` | admin | Change role (not built; roles are set by the seed) |

## Demo (only when `DEMO_MODE=true`; 404 otherwise)
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/api/demo/run-jobs` | hr | Run escalations, freshness nudges and offboarding now for the caller's org |
| POST | `/api/demo/fast-forward` | hr | Move open leave requests 48 hours into the past (audit-logged) |

## Cron
| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/cron/escalations` | `Authorization: Bearer $CRON_SECRET` | Reminders and escalations |
| POST | `/api/cron/freshness` | same | Nudges |
| POST | `/api/cron/offboarding` | same | Revoke access, anonymize due records. Returns `{ revoked, rerouted, anonymized, failed }` |
