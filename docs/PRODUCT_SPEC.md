# Product Spec

Status: v1 for hackathon build. Owner: product lead.

## 1. Problem

Organizations manage HR through spreadsheets, paper forms, email and disconnected systems. This causes duplicated or outdated records, slow approvals, manual payroll preparation, limited reporting, and weak protection of sensitive employee data.

Existing HR systems exist, yet many SMEs stay on spreadsheets because:

- migrating messy data into a clean import template is painful
- frontline staff have no company email or laptop, so web-only tools go unused
- the tools assume the data is already correct

## 2. Positioning

We are the bridge from chaos to a trusted system of record. We start with the mess the organization already has.

**Target customer:** Indian SMEs with 50 to 500 employees, partly frontline workforce (retail, logistics, manufacturing, clinics, schools).

**Out of scope:** statutory payroll calculation (PF, ESI, PT, TDS, net pay), recruitment, performance reviews, learning, custom form builders.

## 3. Users and roles

| Role | Who | Can |
| --- | --- | --- |
| `employee` | Any staff member | See and update own profile (sensitive changes need HR approval), request leave, confirm nudges, see own Who viewed my data |
| `manager` | Team lead | Everything an employee can, plus see direct reports' non-sensitive fields, approve their leave |
| `hr` | HR staff | All employee records, reveal sensitive fields with a reason, run imports, resolve review queue, manage policies, offboard |
| `payroll` | Payroll officer | Read payroll-relevant fields, run pre-payroll check, export |
| `admin` | Org owner | Everything HR can, plus manage roles and org settings |

A user has exactly one role per organization.

## 4. Features and acceptance criteria

IDs are referenced from prompts, tests and pull requests.

### 4.1 Zero-migration ingestion (ING)

- **ING-1** HR can upload one or more `.xlsx`, `.csv`, `.pdf`, `.png` or `.jpg` files (max 10 MB each, 20 files per batch) into one import batch.
- **ING-2** Spreadsheet columns are mapped to the canonical schema (`docs/DATA_MODEL.md` §Canonical import fields). The AI mapper receives headers and at most 3 masked sample rows. If the AI fails, a rule-based mapper using a synonyms dictionary is used. HR can correct the mapping before import.
- **ING-3** Scanned forms are run through OCR, then key-value extraction into canonical fields. Extracted rows are marked `confidence: low` and always go to review.
- **ING-4** Values are normalized: phone to E.164 (default country India), dates to ISO 8601, names to trimmed title case, emails lowercased, PAN format `AAAAA9999A` validated, Aadhaar 12-digit format validated, IFSC format validated.
- **ING-5** Matching uses blocking keys (email, phone, PAN, date of birth plus first initial) then a weighted score. Score ≥ 0.92 auto-links, 0.75 to < 0.92 goes to the review queue, < 0.75 creates a new employee. Auto-link also needs an exact email, PAN or employee code match, or both phone and date of birth; otherwise the score is capped at 0.90 (ADR-005).
- **ING-6** Within one batch, rows that refer to the same person are clustered before matching against existing employees.
- **ING-7** The review queue shows the candidate employee and the incoming row side by side, highlights conflicting fields, and shows the source file and row for each value. HR can: link and pick a value per field, create as new, or discard.
- **ING-8** Every field value stores provenance: source type, source file, source row, import batch, imported at, confidence.
- **ING-9** Every merge is recorded in `merge_log` with before and after snapshots and can be undone by HR.
- **ING-10** The batch summary shows: rows read, employees created, auto-linked, sent to review, discarded, errors.

### 4.2 Data freshness (FRS)

- **FRS-1** Each tracked field has a `verified_at` timestamp. Decay windows: bank details 180 days; phone, email, address, emergency contact 365 days; others 730 days.
- **FRS-2** Field freshness = 1.0 if within window, falling linearly to 0 at 2× the window. Record score = weighted average × 100, where payroll-critical fields (bank account, IFSC, PAN) weigh 3 and others weigh 1. Org score = mean of active employees' record scores.
- **FRS-3** A daily job selects stale fields and sends at most one nudge per employee per 7 days, through the employee's preferred channel.
- **FRS-4** A nudge is a signed link to a no-login page: "Is your [field] still [masked value]?" with Yes and Update. Yes sets `verified_at = now()`. Update collects a new value.
- **FRS-5** Updates to bank account, IFSC, PAN or Aadhaar via nudge or self-service create a `change_request` that HR must approve before the value changes.
- **FRS-6** The dashboard shows the org freshness score and a list of the stalest records.

### 4.3 Approvals (APR)

- **APR-1** Employees request leave with type, start date, end date and optional reason. Days are counted excluding weekends and org holidays.
- **APR-2** On submit, active policy rules run in priority order. A matching `auto_approve` rule approves immediately and records the rule ID. Default rule: casual leave, 1 day or less, sufficient balance, and fewer than 30% of the team on leave that day.
- **APR-3** Otherwise the request goes to the employee's manager, or the manager's active delegate.
- **APR-4** The approver receives a notification with one-tap Approve and Reject links. Links are signed, single-use, valid 72 hours, bound to that approver.
- **APR-5** SLA: reminder at 24 hours, escalation to the approver's manager (or HR if none) at 48 hours. Each escalation issues new tokens and invalidates old ones.
- **APR-6** Approval deducts the leave balance and writes `attendance` rows with status `leave`. Rejection requires a reason.
- **APR-7** The employee sees a timeline: submitted, who holds it now, reminders, escalations, decision.
- **APR-8** Every state change writes to `audit_log`.

### 4.4 Pre-payroll check (PAY)

- **PAY-1** Payroll or HR starts a check for a month. The check runs all rules and stores flags.
- **PAY-2** Checks:

| Code | Severity | Rule |
| --- | --- | --- |
| `ABSENT_NO_LEAVE` | critical | Attendance `absent` on a working day with no approved leave |
| `MISSING_BANK` | critical | Active employee with no bank account or IFSC |
| `UNAPPROVED_SALARY_CHANGE` | critical | Salary record effective this month with no `approved_by` |
| `EXITED_PAID_FULL_MONTH` | critical | Exit date inside the month but attendance marked present after exit |
| `DUPLICATE_BANK` | critical | Two active employees share a bank account (compared by keyed hash) |
| `STALE_BANK` | warning | Bank details not verified in 180 days |
| `JOINER_NO_DOCS` | warning | Joined this month and PAN missing |
| `PAY_OUTLIER` | warning | Gross pay differs > 2 standard deviations from the employee's previous 3 months |

- **PAY-3** Each flag links to the page where it can be fixed. Re-running the check recalculates.
- **PAY-4** Export is blocked while unresolved critical flags exist, unless HR overrides each with a written reason (logged).
- **PAY-5** Export formats: generic CSV and a Tally-friendly CSV. Columns defined in `docs/API.md`. Exports are logged in `access_log` with action `export`.

### 4.5 Visible privacy (PRV)

- **PRV-1** Field-level access per role as defined in `docs/SECURITY_MODEL.md` §Permission matrix, enforced in the database.
- **PRV-2** Sensitive values display masked (`XXXX-XXXX-4421`). HR, admin and payroll may reveal one value at a time after entering a reason. Reveals are logged.
- **PRV-3** Denied access attempts are logged with action `denied`.
- **PRV-4** Every employee has a Who viewed my data page listing views, reveals, exports and denied attempts on their record: who, what field, when, reason.
- **PRV-5** Offboarding: HR sets an exit date. On that date the job revokes the user's sessions and tokens, sets status `exited`, and schedules data for anonymization after the retention period (default 8 years for payroll records, 1 year for other personal data, configurable).
- **PRV-6** `audit_log` and `access_log` are append-only and hash-chained. An admin page verifies the chain and reports the first broken row, if any.

### 4.6 Plain-language reports (RPT)

- **RPT-1** Users type a question. The AI converts it to a **query spec** (JSON validated by Zod), never SQL. The server compiles the spec to a parameterized query against reporting views.
- **RPT-2** Reporting views contain no sensitive columns. Queries run with the asker's own session so RLS applies.
- **RPT-3** If the question needs data the role cannot see, the answer is a refusal and the attempt is logged as `denied`.
- **RPT-4** Results render as a number, table, bar chart or line chart.
- **RPT-5** Each role has 6 to 10 preset questions that work without AI.

### 4.7 Dashboard (DSH)

- **DSH-1** HR and admin see: headcount, org freshness score, pending approvals and median approval time (last 30 days), open review queue items, last payroll check result.
- **DSH-2** Managers see their team's pending approvals and who is on leave this week.
- **DSH-3** Employees see their leave balance, pending requests and any open nudges.

## 5. Non-functional requirements

- Works on a 360 px wide phone screen. Action-link pages load without login.
- Page loads under 2 seconds on local demo data (500 employees).
- Accessibility: labelled inputs, keyboard navigable, colour is never the only signal.
- Language: English UI. Store names in UTF-8; do not assume Latin script.

## 6. Success metrics (measured in the demo)

| Metric | Measure |
| --- | --- |
| Duplicates removed | Rows uploaded minus golden records created |
| Time to migrate | Seconds from upload to batch summary |
| Median approval time | Request to decision, from `leave_requests` timestamps |
| Payroll errors caught | Critical flags raised before export |
| Freshness score | Org score before and after a nudge round |
| Unauthorized views blocked | Count of `denied` rows in `access_log` |
