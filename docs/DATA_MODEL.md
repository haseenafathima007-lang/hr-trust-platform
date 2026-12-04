# Data Model

Postgres on Supabase. All tables live in schema `public`, have RLS enabled, and carry `org_id` unless noted. Timestamps are `timestamptz` defaulting to `now()`. Primary keys are `uuid` defaulting to `gen_random_uuid()`.

This document is the contract. Migrations must match it. If you change the schema, update this file in the same pull request.

## 1. Enums

```sql
create type app_role        as enum ('employee','manager','hr','payroll','admin');
create type employee_status as enum ('active','exited');
create type source_type     as enum ('import_sheet','import_ocr','self_service','nudge','hr_edit','system');
create type confidence      as enum ('high','medium','low');
create type batch_status    as enum ('uploaded','mapping','processing','review','completed','failed');
create type row_status      as enum ('pending','auto_linked','in_review','created','linked','discarded','error');
create type leave_status    as enum ('submitted','auto_approved','pending','escalated','approved','rejected','cancelled');
create type attendance_status as enum ('present','absent','half_day','leave','holiday','weekly_off');
create type flag_severity   as enum ('critical','warning');
create type access_action   as enum ('view','reveal','export','denied');
create type notify_channel  as enum ('email','whatsapp','sms','console');
create type change_status   as enum ('pending','approved','rejected');
```

## 2. Identity and organization

### organizations
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK | |
| name | text not null | |
| settings | jsonb not null default '{}' | holidays, retention periods, default country |
| created_at | timestamptz | |

### profiles
One row per signed-in user. `id` equals `auth.users.id`.
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK, FK auth.users | |
| org_id | uuid FK organizations | |
| employee_id | uuid FK employees null | links user to their employee record |
| role | app_role not null default 'employee' | |
| preferred_channel | notify_channel default 'email' | |
| disabled | boolean not null default false | set by offboarding (added in Phase 6); disabled users are rejected by middleware |
| created_at | timestamptz | |

### RLS helper functions
Create as `security definer`, `stable`, `set search_path = public`:

- `auth_org_id() returns uuid`: org of the current user
- `auth_role() returns app_role`: role of the current user
- `auth_employee_id() returns uuid`: employee record of the current user
- `is_manager_of(target uuid) returns boolean`: true if current user's employee is `manager_id` of target
- `has_role(variadic roles app_role[]) returns boolean`

## 3. Employees

### departments
`id, org_id, name, created_at`. Unique `(org_id, name)`.

### employees
Non-sensitive fields only.
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK | |
| org_id | uuid | |
| employee_code | text | unique per org when present |
| full_name | text not null | |
| email | text | lowercased |
| phone | text | E.164 |
| date_of_birth | date | |
| gender | text | free text, optional |
| department_id | uuid FK departments | |
| designation | text | |
| location | text | |
| manager_id | uuid FK employees | |
| date_of_joining | date | |
| date_of_exit | date | |
| status | employee_status default 'active' | |
| address | text | |
| emergency_contact_name | text | |
| emergency_contact_phone | text | |
| created_at, updated_at | timestamptz | |

### employee_sensitive
One row per employee. Ciphertext columns are AES-256-GCM output encoded as `base64(iv|tag|ciphertext)`, produced in app code.
| Column | Type | Notes |
| --- | --- | --- |
| employee_id | uuid PK FK employees | |
| org_id | uuid | |
| pan_enc | text | |
| pan_last4 | text | |
| aadhaar_enc | text | |
| aadhaar_last4 | text | |
| bank_account_enc | text | |
| bank_account_last4 | text | |
| bank_account_hash | text | HMAC-SHA256 with `FIELD_HASH_KEY`, for duplicate detection |
| pan_hash | text | HMAC-SHA256 with `FIELD_HASH_KEY` of `pan:<PAN>`, so imports can match on PAN without decrypting (migration 0012) |
| ifsc | text | not secret, stored plain |
| updated_at | timestamptz | |

### field_provenance
One row per employee per tracked field, holding the current value's origin and freshness.
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK | |
| org_id | uuid | |
| employee_id | uuid FK | |
| field_name | text | canonical field name |
| source | source_type | |
| source_ref | jsonb | `{ batch_id, file_name, row_number }` or `{ change_request_id }` |
| confidence | confidence | |
| verified_at | timestamptz | |
| updated_at | timestamptz | |
Unique `(employee_id, field_name)`.

### change_requests
Employee-initiated changes to sensitive fields that need HR approval.
`id, org_id, employee_id, field_name (pan|aadhaar|bank_account|ifsc), new_value_enc, new_value_last4, new_value_hash, new_value_plain (IFSC only, not secret), status change_status, requested_via source_type, decided_by, decided_at, created_at`. Approval copies ciphertext, last4 and hash, so nothing is decrypted (migration 0013).

## 4. Ingestion

### import_batches
`id, org_id, uploaded_by, status batch_status, column_mapping jsonb, stats jsonb, created_at, completed_at`.
`stats` = `{ rows_read, created, auto_linked, in_review, discarded, errors, duration_ms }`.

### import_files
`id, org_id, batch_id, file_name, mime_type, storage_path, kind ('sheet'|'scan'), created_at`.

### import_rows
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK | |
| org_id, batch_id, file_id | uuid | |
| row_number | int | 1-based, as in source file |
| raw | jsonb | original cells. Only cells mapped to a non-sensitive canonical field stay plain; cells in sensitive, ignored or unrecognised columns are stored as `{ enc }` |
| normalized | jsonb | canonical fields after normalization (sensitive values encrypted) |
| validation_errors | jsonb | `[{ field, code, message }]` |
| cluster_key | text | in-batch cluster id |
| matched_employee_id | uuid | |
| match_score | numeric(4,3) | |
| status | row_status | |
| created_at | timestamptz | |

### review_items
`id, org_id, batch_id, row_id, candidate_employee_id, score, conflicts jsonb, status ('open'|'resolved'), resolution ('linked'|'created'|'discarded'), resolved_by, resolved_at, created_at`.
`conflicts` = `[{ field, existing, incoming, existing_source, incoming_source }]` (sensitive values masked).

### merge_log
`id, org_id, employee_id, row_id, action ('auto_link'|'link'|'create'|'undo'), before jsonb, after jsonb, actor_id, created_at`.

### Ingestion functions (migration 0012)
All require `hr` or `admin` in the caller's own organization. Reads are `security definer` because column grants hide the needed columns; every write is `security invoker`, so RLS applies.

| Function | Kind | Purpose |
| --- | --- | --- |
| `ingest_candidates(emails, phones, codes, pan_hashes, bank_hashes, dobs)` | definer, read | Match candidates by blocking keys (never the whole table, no plaintext identifiers) |
| `ingest_employee_snapshot(employee)` | definer, read | Employee + sensitive (ciphertext, last4, hashes) + provenance, for `merge_log` before/after |
| `ingest_row_payload(rows[])` | definer, read | `import_rows.normalized` (sensitive values stay encrypted) for review and undo |
| `ingest_write(table, mode, id, values)` | invoker | Insert/update only the listed columns of `employees` or `employee_sensitive` |
| `ingest_apply(payload)` | invoker | One cluster or one review decision in one transaction: employee, sensitive, provenance, rows, review items, `merge_log`, audit |
| `undo_merge(merge, conflicts)` | invoker | Restore the `before` snapshot, log `undo`, reopen the rows for review |
| `append_audit_self(...)` | definer | Audit entry as the signed-in HR/admin user, inside the caller's transaction |

`import_rows.normalized` stores sensitive fields as `{ enc, last4?, hash }` (no `last4` for `monthly_gross`); `raw` stores cells mapped to sensitive fields as `{ enc }`. `merge_log.after` also carries `row_ids` (the rows merged). `import_batches.stats` adds `open_review`.

### Canonical import fields
`employee_code, full_name, email, phone, date_of_birth, gender, department, designation, location, manager_email, date_of_joining, date_of_exit, address, emergency_contact_name, emergency_contact_phone, pan, aadhaar, bank_account, ifsc, monthly_gross`.

## 5. Leave and attendance

### leave_types
`id, org_id, code ('CL'|'SL'|'EL'|'LOP'), name, annual_quota numeric`.

### leave_balances
`id, org_id, employee_id, leave_type_id, year int, balance numeric`. Unique `(employee_id, leave_type_id, year)`.

### leave_requests
| Column | Type | Notes |
| --- | --- | --- |
| id | uuid PK | |
| org_id, employee_id, leave_type_id | uuid | |
| start_date, end_date | date | |
| days | numeric | working days |
| reason | text | |
| status | leave_status | |
| current_approver_id | uuid FK employees | |
| escalation_level | int default 0 | |
| sla_due_at | timestamptz | submitted + 48 h |
| assigned_at | timestamptz | when the current approver was assigned; reset on escalation (SLA clock, migration 0014) |
| reminder_sent_at | timestamptz | |
| auto_rule_id | uuid FK policy_rules | |
| decided_by | uuid FK employees | |
| decided_at | timestamptz | |
| decision_note | text | required on reject |
| created_at, updated_at | timestamptz | |

### Approval functions (migration 0014, ADR-010)
| Function | Caller | Purpose |
| --- | --- | --- |
| `submit_leave(type, start, end, reason)` | employee (self) | Validates (dates, overlap, ≤ 30 days in the past), counts working days, runs active rules by priority, auto-approves or assigns manager / delegate / HR |
| `decide_leave(request, decision, note)` | current approver or hr/admin, never the requester | Approve (deduct balance unless LOP, attendance `leave` per working day) or reject (note ≥ 5 chars); revokes the request's tokens; one transaction |
| `decide_leave_as(request, decision, note, actor)` | service role (no-login link) | Same, for the verified token recipient, who must still be the current approver |
| `cancel_leave(request)` | requester | Before a decision; revokes tokens |
| `escalate_leave(request, expected_level, assigned_before, new_approver)` / `remind_leave(request, assigned_before)` | service role (job) | Compare-and-set (escalate uses `FOR UPDATE SKIP LOCKED`), so repeated or concurrent runs act once |
| `create_delegation(delegate, start, end)` | manager, hr, admin | Delegate own approvals |
| `my_pending_approvals()`, `leave_timeline(request)` | signed in | Requests held by the caller; APR-7 timeline from `audit_log` |
| `leave_working_dates`, `leave_rule_matches`, `leave_context`, `leave_route`, `leave_hr_fallback` | internal / service role | Shared logic, mirrored in `src/lib/approvals` |

No role writes `leave_requests` directly (the 0005 insert/update/delete policies are dropped); the trigger `leave_requests_guard` refuses inserts that are not `submitted` and any status change outside the transition table. `policy_rules.rule` must satisfy `policy_rule_valid()` (check constraint, mirrors `PolicyRuleSchema`).

Rule context: team = active employees sharing the requester's manager (including the requester); `teamOnLeaveThatDay` = most teammates already on approved leave on any working day of the range; `maxTeamOnLeavePct` passes when that count × 100 / team size is below the limit.

### action_tokens
Used for approval links and nudge links.
`id, org_id, purpose ('approve'|'reject'|'nudge'), subject_id uuid, recipient_employee_id, token_hash text unique, expires_at, used_at, revoked_at, created_at`.

### policy_rules
`id, org_id, name, priority int, rule jsonb, active bool, created_at`. `rule` follows the schema in `src/lib/approvals/rules.ts`.

### delegations
`id, org_id, approver_id, delegate_id, start_date, end_date`.

### attendance
`id, org_id, employee_id, date, status attendance_status, source source_type`. Unique `(employee_id, date)`.

### holidays
`id, org_id, date, name`.

## 6. Payroll inputs

### salary_records
`id, org_id, employee_id, effective_from date, gross_enc, basic_enc, approved_by uuid null, approval_ref text, created_at`.

### payroll_checks
`id, org_id, period date (first of month), status ('running'|'done'), stats jsonb, signature text, created_by, created_at`. `stats` = `{ employees, clean, critical, warning, critical_issues, by_code }`. `signature` is the server's HMAC over the check identity and flag count; export refuses a check without a valid one (migration 0015).

### payroll_flags
`id, org_id, check_id, employee_id, code text, severity flag_severity, message text, fix_url text, issue_key text, resolved bool, override_reason text, overridden_by uuid, created_at`. `issue_key` groups flags that are one problem (both people sharing a bank account). Flags are resolved only through `override_payroll_flag()` (HR/admin, reason ≥ 15 characters); there is no direct UPDATE.

### Payroll functions (migrations 0015, 0016)
| Function | Caller | Purpose |
| --- | --- | --- |
| `payroll_check_inputs(period)` | hr, admin, payroll | Employees active in the period with bank/IFSC/PAN presence, keyed bank hash and bank `verified_at` (no plaintext, no ciphertext) |
| `payroll_salary_history(user, period)` | service role via `src/lib/audit` | Salary ciphertext for PAY_OUTLIER; one `access_log` row per run |
| `payroll_export_rows(user, check, format)` | service role via `src/lib/audit` | Refuses while unresolved critical flags exist; writes one `access_log` `export` row per employee and the `payroll_exports` row |
| `override_payroll_flag(flag, reason)` | hr, admin | PAY-4 override, audit-logged |
| `payroll_complete_check(user, check, stats, signature)` | service role via `src/lib/audit` | Marks the operator's own running check done with server-computed stats and signature; writes the `payroll_check_run` audit entry |

Write paths (0016): browser sessions may insert only a new `running`, unsigned check of their own and unresolved flags into it. They cannot update checks or insert `payroll_exports` rows, so a check's summary and the export history come only from the server.

### payroll_exports
`id, org_id, check_id, format ('generic'|'tally'), row_count int, created_by, created_at`.

## 7. Freshness and notifications

### nudges
`id, org_id, employee_id, field_name, channel notify_channel, token_id uuid FK action_tokens, status ('sent'|'confirmed'|'updated'|'expired'), sent_at, responded_at`.

### Profile and freshness functions (migration 0013)
| Function | Kind | Purpose |
| --- | --- | --- |
| `update_own_profile(changes)` | definer | Caller's own phone, email, address, emergency contact only; provenance `self_service`; audit |
| `hr_update_employee(employee, changes)` | invoker (hr/admin) | Non-sensitive HR edits; provenance `hr_edit`; audit |
| `profile_masked(target)` | definer | Called on every profile view: one `access_log` row (`*masked*`) whenever the viewer is not the subject (`view` for anyone allowed to see the profile, managers included; `denied` otherwise). Returns last4 values + IFSC only to self, hr, admin, payroll |
| `employee_freshness_inputs(ids)` / `freshness_inputs(org, ids)` | definer | Per tracked field with a value: `verified_at` only (no values). The second is service-role only, for jobs |
| `create_change_request(...)` / `decide_change_request(id, decision)` | definer | FRS-5 change requests; decide is hr/admin |
| `change_request_payload(id)` | definer (hr/admin) | Stored request value for the server-side integrity check before approval (`src/lib/crypto/change-requests.ts`); logged to `access_log`. A value whose ciphertext, last4 or hash doesn't check out is rejected, never approved |
| `apply_nudge_response(nudge, choice, value, change)` | definer, service role | Applies a nudge answer atomically; audit actor is the recipient |

### notifications
Outbox of every message sent. In dev the console provider writes here and `/dev/outbox` lists them.
`id, org_id, recipient_employee_id, channel, subject, body, link_url, sent_at, provider_ref`.

## 8. Audit and privacy

### audit_log (append-only, hash-chained)
`id bigserial PK, org_id, actor_id, entity text, entity_id uuid, action text, before jsonb, after jsonb, created_at, prev_hash text, hash text`.

### access_log (append-only, hash-chained)
`id bigserial PK, org_id, actor_id, subject_employee_id (nullable: null for refused report questions not tied to one person), field_name text, action access_action, reason text, created_at, prev_hash text, hash text`.

Hash rule: `hash = sha256(prev_hash || canonical_json(row without id, prev_hash or hash))`. First row per org uses `prev_hash = 'GENESIS'`. Rows are written through `src/lib/audit/` with a per-org advisory lock so the chain stays linear.

### offboarding
`employee_id PK, org_id, exit_date, access_revoked_at, anonymize_after date, anonymized_at, payroll_retain_until date, scheduled_by uuid, created_at`. `anonymize_after` = exit date + `settings.retention.personalYears` (default 1); `payroll_retain_until` = exit date + `settings.retention.payrollYears` (default 8). Rows change only through `offboard_employee()` and the offboarding job (no direct INSERT, UPDATE or DELETE since migration 0017).

### Privacy functions (migration 0017)
| Function | Caller | Purpose |
| --- | --- | --- |
| `log_denied_access(user, subject, field, reason)` | service role via `src/lib/audit` | PRV-3: a refusal by the application guard. Unknown or other-tenant subjects are logged with a null subject |
| `subject_access_log(subject, filter, limit, before)` | self, hr, admin | PRV-4: the subject's access log, newest first, with actor name and current role |
| `subject_access_summary(subject, since)` | self, hr, admin | Counts of views, reveals, exports and denied attempts |
| `offboard_employee(employee, exit, anonymize_after, payroll_until)` | hr, admin | PRV-5: sets `employees.date_of_exit`, upserts the offboarding row, audit-logged. Refuses yourself, an exit before joining, or an employee whose access was already revoked |
| `offboarding_revoke_access(employee, today)` | service role (job) | On the exit date: status `exited`; revoke action tokens to or about the employee (including their leave requests' links); role `employee` and `disabled`; delete auth sessions; `access_revoked_at`; audit |
| `offboarding_reroute_approvals(employee)` | service role (job) | After access is revoked: leave requests waiting on the leaver move to the next approver from `leave_route()`; old links revoked; `leave_rerouted` audit. The job sends the new approver fresh links |
| `employee_active(org, employee)` | service role, and inside `leave_route()` | Active employee whose login (if any) is not disabled. `leave_route()` (redefined in 0017) skips a manager or delegate who is not active and falls back to HR; `verifyToken` refuses links whose recipient is not active |
| `offboarding_anonymize(employee, today)` | service role (job) | After `anonymize_after`: name becomes "Former employee <first 8 of id>"; email, phone, address, date of birth, gender and emergency contact cleared; `employee_sensitive` keeps only `bank_account_hash`; change request values, matched import row values, merge snapshots and notifications sent to the employee are cleared. Leave, attendance and salary rows stay linked by id; logs are never touched |

Hash chains are verified in TypeScript (`src/lib/audit/chain.ts`) using the same canonical JSON rules as the SQL writers; `first_broken_log()` remains as a SQL cross-check.

### report_queries
`id, org_id, actor_id, question text, spec jsonb, allowed bool, created_at`.

## 9. Reporting views

No sensitive columns. Created with `security_invoker = true` so RLS of the caller applies.

- `v_report_employees`: id, department, designation, location, status, date_of_joining, date_of_exit, manager_id
- `v_report_leave`: employee_id, department, leave_type_code, start_date, end_date, days, status, created_at, decided_at
- `v_report_attendance`: employee_id, department, date, status

Report functions (migration 0018), all callable by `authenticated`:
| Function | Purpose |
| --- | --- |
| `report_fields()` | The allow-list: (view, field, type) for exactly the columns above. `src/lib/reports/spec.ts` `ALLOWED_FIELDS` must match it (integration test) |
| `report_sql(spec jsonb)` | Builds the statement from a spec. Identifiers are the allow-list's own strings via `format('%I')`; operators, functions, casts and sort directions come from fixed branches; every value is read from the bound parameter `$1` (for example `($1->'filters'->0->'value' #>> '{}')::date`) and never written into the SQL text. Raises 22023 on anything outside the allow-list |
| `run_report(spec jsonb)` | `SECURITY INVOKER`: runs `report_sql(spec)` with `using spec`, so the caller's RLS applies through the `security_invoker` views. Returns `(g1 text, g2 text, bucket date, value numeric)` |

Logged reads (migration 0019): `employees.email` and `phone` are no longer granted to `authenticated`. Profiles read contact and private details through `profile_details(target)`, which writes one `access_log` row (`profile`, or `denied`) for anyone but the subject; `employee_private_details()` also logs (`private_details`). The ingestion readers that return whole records are service-role only (`ingest_employee_snapshot_for`, `ingest_candidates_for`, `ingest_row_payload_for`, called from `src/lib/audit` with the verified user). `ingest_employee_snapshot()` stays executable for the SECURITY INVOKER `ingest_apply()`/`undo_merge()` but answers only when they set the transaction-local flag `hrtrust.internal_snapshot`, so direct calls are refused. Managers in import rows are resolved with `ingest_employee_ids_by_email()` (ids only).

Refused report questions are logged in `access_log` with `subject_employee_id` null and `field_name` `report:<category>`.

## 10. RLS summary

| Table | employee | manager | hr / admin | payroll |
| --- | --- | --- | --- | --- |
| employees | own row | own + direct reports | all in org | all in org (read) |
| employee_sensitive | own row (masked) | own row (masked) | all in org | all in org (read) |
| salary_records | none | none | all in org | all in org (read) |
| leave_requests | own | own + reports | all | read |
| import_* / review_items | none | none | all | none |
| payroll_* | none | none | all | run checks and export; overrides require HR/admin and a written reason |
| audit_log | none | none | read | none |
| access_log | rows where subject = self (read) | same | read all | own subject rows |
| policy_rules | read | read | all | read |

Write policies are stricter than read: employees cannot update `employees` directly; self-service edits go through server actions that validate and create `change_requests` where required. No role has UPDATE or DELETE on `audit_log` or `access_log`.

Private employee fields are available only through a role-checked database function. Salary amounts have a fixed mask. Canonical log JSON uses PostgreSQL jsonb text with UTC timestamps.

Authenticated clients can select only import-row metadata. Raw and normalized payloads require a trusted server path. The server-only audited ciphertext RPC derives role and tenant from the verified Auth user and appends the reveal or denial in the same transaction. Salary reveals select the most recent effective record. The chain verifier uses PostgreSQL canonical JSON and UTC timestamp precision.
