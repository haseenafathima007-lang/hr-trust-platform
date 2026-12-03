# Phase 4: Approvals that don't wait

**Goal:** leave requests that auto-approve routine cases, reach the right approver (or their delegate) as one-tap links, and escalate on a timer.
**Spec IDs:** APR-1 to APR-8
**Build model:** Codex, GPT-5.3-Codex, reasoning high
**Verify model:** Claude Code, **Opus 5.5**
**Branch:** `phase-4/approvals`
**Time budget:** 3 to 5 hours

---

## Master prompt (paste into Codex)

```text
You are a senior engineer who builds workflow engines. Correctness of state transitions and token security matter more than UI polish.

FIRST: read AGENTS.md, docs/PRODUCT_SPEC.md §4.3 (APR-1..APR-8), docs/DATA_MODEL.md §5, docs/API.md "Leave and approvals" and "Action links", docs/DECISIONS.md ADR-006, and the existing src/lib/actions (Phase 3) which you must reuse, not duplicate.

TASK:

1. src/lib/approvals/ (pure logic + tests first):
   - workingDays(start, end, holidays): excludes Saturdays, Sundays and org holidays. (Assume a 5-day week; make weekly-off days a parameter with default [6, 0].)
   - stateMachine.ts: allowed transitions only:
       submitted → auto_approved | pending
       pending → approved | rejected | escalated | cancelled
       escalated → approved | rejected | escalated | cancelled
     transition(request, event, ctx) returns the new state or throws InvalidTransition. Exhaustive tests for every allowed and every disallowed transition.
   - rules.ts: Zod schema for policy rule JSON:
       { action: 'auto_approve'|'route_to_hr', when: { leaveTypes?: string[], maxDays?: number, requireBalance?: boolean, maxTeamOnLeavePct?: number, minNoticeDays?: number } }
     evaluateRules(rules sorted by priority, context) → first matching rule or null. Context = { leaveTypeCode, days, balance, teamSize, teamOnLeaveThatDay (max across the date range), noticeDays }.
     Default seed rule (APR-2): auto_approve when leaveTypes ['CL'], maxDays 1, requireBalance true, maxTeamOnLeavePct 30.
   - routing.ts: resolveApprover(employee, date, delegations, managers) → manager, or active delegate covering that date, or HR fallback if no manager. escalationTarget(currentApprover) → approver's manager, else an hr user, never the requester themselves (if computed target == requester, skip a level).
   - sla.ts: given now and request, returns 'none' | 'remind' (≥ 24 h since assignment and no reminder yet) | 'escalate' (≥ 48 h since assignment). Assignment time resets on escalation.

2. src/lib/approvals/service.ts (DB orchestration):
   - submitLeave(input): validate (Zod, end ≥ start, not in the past beyond 30 days, no overlap with the employee's own non-rejected/non-cancelled requests), compute days, load balance, team stats, run rules. Auto-approve → apply approval effects immediately with auto_rule_id. Else set pending, current_approver_id, sla_due_at = now + 48 h, issue two tokens (approve, reject) for the approver via src/lib/actions with subjectId = request id, send notification with both links. Audit every step.
   - decide(requestId, decision, note, actor): decision 'rejected' requires note ≥ 5 chars. Only current_approver (or hr/admin) may decide. On approve: in ONE transaction deduct balance (fail if insufficient unless leave type LOP), insert attendance rows with status 'leave' for each working day, set decided_by/decided_at, revoke remaining tokens for the request. Notify the employee.
   - cancel(requestId): only the requester, only before a decision; revoke tokens.
   - Token-based decisions from /a/[token] call decide() with the token's recipient as actor after consumeToken succeeds. The reject purpose page asks for a note.

3. Escalation job src/jobs/escalations.ts:
   - Find pending/escalated requests; for 'remind' send a reminder with the SAME links (do not reissue); for 'escalate' revoke old tokens, set escalation_level+1, new current_approver, reset assignment time and sla_due_at, issue new tokens, notify new approver and inform the employee. Idempotent: running it twice in a row must not double-escalate or double-remind. Use SELECT ... FOR UPDATE SKIP LOCKED or an equivalent guard.
   - Wire /api/cron/escalations and pnpm jobs:run.
   - For the demo, support env APPROVAL_SLA_SCALE (default 1) that divides the 24 h and 48 h thresholds (e.g. 1440 → 1 and 2 minutes). Add it to .env.example and src/lib/env.ts with a comment.

4. Extend /a/[token] page (switch on purpose) with:
   - 'approve': summary card (employee name, type, dates, days, balance after approval, team members already on leave those days), big "Approve" button, secondary "Reject instead" that leads to note entry.
   - 'reject': note textarea (required) and "Reject" button.
   - Results page: "Approved. Esha has been notified." and nothing further actionable.

5. Pages:
   - /leave (all roles): "Request leave" form (type, dates with live working-day count and balance), my requests list with status chips (text + icon).
   - /leave/[id]: timeline (APR-7): submitted, auto-approved by rule X, assigned to, reminder sent, escalated to, decided by, with timestamps in IST.
   - /leave/team (manager): pending approvals with inline approve/reject, and "Who's on leave this week".
   - /leave/delegations (manager): set a delegate for a date range.
   - /policies (hr): list rules with priority, toggle active, a JSON editor validated against the Zod schema with friendly errors.

6. Tests:
   - Unit: workingDays across weekends and holidays; every state transition; evaluateRules cases including team threshold; routing with delegate and with no manager; sla thresholds with APPROVAL_SLA_SCALE.
   - Integration: auto-approve path deducts balance and writes attendance; manager approval via token; token reuse fails; old tokens fail after escalation; escalation job idempotent when run twice; requester cannot approve own request even if they are also a manager of themselves via bad data; insufficient balance blocks approval except LOP; overlapping request rejected.
   - E2E: Esha submits 2 days CL (not auto-approved), Manoj has delegated to a teammate, the delegate opens the link from /dev/outbox while logged out, approves; Esha sees Approved with the timeline.

7. Metrics helper for later dashboards: src/lib/approvals/metrics.ts medianApprovalMinutes(orgId, sinceDays=30) from created_at → decided_at for non-auto decisions, plus autoApprovedPct.

FINISH: pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e. Report files, results, the state transition table as implemented, and anything not verified.
```

---

## Verification prompt (paste into Claude Code, Opus 5.5)

```text
You are a reviewer for workflow correctness and authentication. Do not modify files. Try to break the approval system.

Read AGENTS.md, docs/PRODUCT_SPEC.md §4.3, docs/DECISIONS.md ADR-006, prompts/04-approvals.md, src/lib/approvals/**, src/lib/actions/**, src/jobs/escalations.ts, the /a/[token] page, and the leave routes and tests.

Run pnpm db:reset, pnpm verify, pnpm test:integration, pnpm test:e2e.

Check with evidence:
1. APR-1..APR-8 table: ID → implementation → test → PASS/FAIL.
2. State machine: list every transition the code allows. Any not in the spec is BLOCKING.
3. Attack scenarios — for each, explain whether it is prevented and where:
   a. Forwarded approve link used by someone else (recipient binding: what does the code check when no one is logged in? Is the residual risk documented?)
   b. Same link opened twice quickly (race)
   c. Old link used after escalation
   d. Employee approves their own request via API
   e. Manager approves a request for someone not in their team via API
   f. Employee submits leave for another employee_id in the body
   g. Approve after the employee cancelled
   h. Balance goes negative through two concurrent approvals of different requests
4. Escalation job: idempotent, locked, never escalates to the requester, revokes old tokens, resets SLA.
5. Approval effects (balance, attendance, decided_by, token revocation) happen in one transaction.
6. Every state change writes audit_log with the correct actor (token actions attribute to the recipient).
7. Rule JSON is validated before saving; a malformed rule cannot crash submitLeave.
8. Timeline shows IST times and every event in order.

Report using prompts/README.md "Report format". Any unprevented attack in 3b–3h is BLOCKING; 3a must be at least documented.
```

---

## Expected outputs

**Files**
```
src/lib/approvals/{workingDays,stateMachine,rules,routing,sla,service,metrics}.ts
src/jobs/escalations.ts, src/app/api/cron/escalations/route.ts
src/app/api/leave/**, src/app/api/policies/**, src/app/api/delegations/**
src/app/(app)/leave/{page,[id]/page,team/page,delegations/page}.tsx, src/app/(app)/policies/page.tsx
src/app/a/[token]/page.tsx (extended)
tests/unit/approvals/*.test.ts, tests/integration/approvals*.test.ts, tests/e2e/leave.spec.ts
```

**Results**
| Scenario | Expected |
| --- | --- |
| 1 day CL with balance, team mostly present | Auto-approved instantly, timeline names the rule |
| 2 days CL | Pending, approver gets message with two links in /dev/outbox |
| `APPROVAL_SLA_SCALE=1440`, wait 1 min, run jobs | Reminder sent |
| Wait 2 min, run jobs twice | Escalated once, old links say "no longer valid" |
| Approve link used twice | Second use: "already used" |

---

## Fix prompt (paste into Codex with the report)

```text
Read AGENTS.md, docs/PRODUCT_SPEC.md §4.3 and docs/DECISIONS.md ADR-006. A reviewer checked Phase 4 and found problems. For each BLOCKING issue write a failing test (unit for state logic, integration for races and authorization), then fix. Enforce concurrency in SQL (row locks or conditional updates), not with in-memory checks.

<paste verification report here>

Run pnpm verify, pnpm test:integration, pnpm test:e2e. Report each issue → test → fix → result.
```

**PR title:** `feat(approvals): leave workflow, policy rules, action links and escalation (Phase 4)`
