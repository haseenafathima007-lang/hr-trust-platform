-- Phase 4: leave approvals.
--
-- Employees may only insert their own 'submitted' requests and cannot update requests, balances or
-- attendance (0005). Every state change therefore runs in a security definer function that derives
-- the actor from the session (or, for no-login links, accepts the verified token's recipient from the
-- service role only) and decides for itself: rule matching, working days and routing are computed
-- here, never taken from the caller. The TypeScript in src/lib/approvals mirrors this logic for
-- previews and tests; tests/integration/approvals.test.ts checks the two agree.
-- Allowed transitions (src/lib/approvals/state-machine.ts):
--   submitted → auto_approved | pending
--   pending   → approved | rejected | escalated | cancelled
--   escalated → approved | rejected | escalated | cancelled

alter table public.leave_requests add column assigned_at timestamptz;
create index on public.leave_requests (org_id, status);
create index on public.leave_requests (org_id, current_approver_id);
create index on public.leave_requests (org_id, employee_id, start_date);
create index on public.delegations (org_id, approver_id, start_date);

-- Today in India (all org dates are IST).
create function public.ist_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Working days: Monday–Friday minus the org's holidays (APR-1).
create function public.leave_working_dates(p_org uuid, p_start date, p_end date) returns setof date
language sql stable security definer set search_path = public as $$
  select d::date from generate_series(p_start, p_end, interval '1 day') as g(d)
  where extract(isodow from d) < 6
    and not exists (select 1 from holidays h where h.org_id = p_org and h.date = d::date)
$$;

-- Mirrors PolicyRuleSchema in rules.ts (strict keys, types and ranges). Used by a check constraint on
-- policy_rules and by rule matching, so a malformed rule can never be saved or crash a submission.
create function public.policy_rule_valid(rule jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare w jsonb; k text; v jsonb;
begin
  if rule is null or jsonb_typeof(rule) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(rule) loop
    if k not in ('action','when') then return false; end if;
  end loop;
  if coalesce(rule->>'action', '') not in ('auto_approve','route_to_hr') then return false; end if;
  w := rule->'when';
  if w is null or jsonb_typeof(w) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(w) loop
    v := w->k;
    if k = 'leaveTypes' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then return false; end if;
      if exists(select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'string' or x #>> '{}' not in ('CL','SL','EL','LOP')) then
        return false;
      end if;
    elsif k = 'maxDays' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <= 0 or (v #>> '{}')::numeric > 366 then return false; end if;
    elsif k = 'requireBalance' then
      if jsonb_typeof(v) <> 'boolean' then return false; end if;
    elsif k = 'maxTeamOnLeavePct' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <= 0 or (v #>> '{}')::numeric > 100 then return false; end if;
    elsif k = 'minNoticeDays' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)
         or (v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 365 then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- New and edited rules must be valid. NOT VALID keeps any older stored rows (they are skipped when matching).
alter table public.policy_rules add constraint policy_rules_rule_valid check (public.policy_rule_valid(rule)) not valid;

-- One rule's `when` against a context (mirrors rules.ts ruleMatches).
create function public.leave_rule_matches(rule jsonb, ctx jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when not public.policy_rule_valid(rule) then false else
    (not coalesce(rule->'when', '{}'::jsonb) ? 'leaveTypes'
      or (ctx->>'leaveTypeCode') in (select jsonb_array_elements_text(rule->'when'->'leaveTypes')))
    and (not coalesce(rule->'when', '{}'::jsonb) ? 'maxDays'
      or (ctx->>'days')::numeric <= (rule->'when'->>'maxDays')::numeric)
    and (coalesce((rule->'when'->>'requireBalance')::boolean, false) = false
      or ((ctx->>'balance') is not null and (ctx->>'balance')::numeric >= (ctx->>'days')::numeric))
    and (not coalesce(rule->'when', '{}'::jsonb) ? 'maxTeamOnLeavePct'
      or ((ctx->>'teamSize')::numeric > 0
          and (ctx->>'teamOnLeaveThatDay')::numeric * 100 / (ctx->>'teamSize')::numeric
              < (rule->'when'->>'maxTeamOnLeavePct')::numeric))
    and (not coalesce(rule->'when', '{}'::jsonb) ? 'minNoticeDays'
      or (ctx->>'noticeDays')::numeric >= (rule->'when'->>'minNoticeDays')::numeric)
  end
$$;

-- Rule context (mirrors RuleContext in rules.ts). Team = active employees with the same manager,
-- including the requester; teamOnLeaveThatDay = the most teammates (excluding the requester)
-- already on approved leave on any working day in the range.
create function public.leave_context(p_employee uuid, p_type uuid, p_start date, p_end date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e employees; t leave_types; v_days int; v_bal numeric; v_team uuid[]; v_max int;
begin
  select * into e from employees where id = p_employee;
  select * into t from leave_types where id = p_type and org_id = e.org_id;
  select count(*) into v_days from leave_working_dates(e.org_id, p_start, p_end);
  select b.balance into v_bal from leave_balances b
  where b.employee_id = p_employee and b.leave_type_id = p_type and b.year = extract(year from p_start)::int;
  if e.manager_id is null or e.manager_id = e.id then
    v_team := array[e.id];
  else
    select array_agg(x.id) into v_team from employees x
    where x.org_id = e.org_id and x.manager_id = e.manager_id and x.status = 'active';
    if v_team is null or not (e.id = any(v_team)) then v_team := coalesce(v_team, '{}') || e.id; end if;
  end if;
  select coalesce(max(n), 0) into v_max from (
    select w.d, count(distinct r.employee_id) as n
    from leave_working_dates(e.org_id, p_start, p_end) as w(d)
    join leave_requests r on r.org_id = e.org_id and r.employee_id = any(v_team) and r.employee_id <> e.id
      and r.status in ('approved','auto_approved') and w.d between r.start_date and r.end_date
    group by w.d) x;
  return jsonb_build_object('leaveTypeCode', t.code, 'days', v_days, 'balance', v_bal,
    'teamSize', cardinality(v_team), 'teamOnLeaveThatDay', v_max, 'noticeDays', p_start - ist_today());
end;
$$;

-- HR fallback approver: first active HR login, never the given employee.
create function public.leave_hr_fallback(p_org uuid, p_exclude uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select p.employee_id from profiles p join employees e on e.id = p.employee_id
  where p.org_id = p_org and p.role = 'hr' and not p.disabled and e.status = 'active'
    and p.employee_id is distinct from p_exclude
  order by p.employee_id limit 1
$$;

-- APR-3: manager, or the manager's delegate active on p_date, or HR when there is no manager.
-- Mirrors routing.ts resolveApprover. Never returns the requester.
create function public.leave_route(p_employee uuid, p_date date)
returns table(approver uuid, via text) language plpgsql stable security definer set search_path = public as $$
declare e employees; v_delegate uuid;
begin
  select * into e from employees where id = p_employee;
  if e.manager_id is null or e.manager_id = e.id then
    return query select leave_hr_fallback(e.org_id, e.id), 'hr'::text; return;
  end if;
  select d.delegate_id into v_delegate from delegations d
  where d.org_id = e.org_id and d.approver_id = e.manager_id and p_date between d.start_date and d.end_date
    and d.delegate_id <> e.id
  order by d.start_date desc, d.id limit 1;
  if v_delegate is not null then return query select v_delegate, 'delegate'::text; return; end if;
  return query select e.manager_id, 'manager'::text;
end;
$$;

-- The single place approval effects happen (APR-6), inside the caller's transaction.
create function public.leave_apply_decision(p_request uuid, p_event text, p_note text, p_actor uuid, p_rule uuid)
returns leave_status language plpgsql security definer set search_path = public as $$
declare r leave_requests; v_code text; v_bal numeric; v_status leave_status;
begin
  select * into r from leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  if (p_event = 'auto_approve' and r.status <> 'submitted')
     or (p_event in ('approve','reject') and r.status not in ('pending','escalated'))
     or p_event not in ('auto_approve','approve','reject') then
    raise exception 'This request can no longer be decided' using errcode = '55000';
  end if;

  if p_event = 'reject' then
    if p_note is null or length(btrim(p_note)) < 5 then
      raise exception 'A reason of at least 5 characters is required' using errcode = '22023';
    end if;
    v_status := 'rejected';
  else
    select code into v_code from leave_types where id = r.leave_type_id;
    if v_code <> 'LOP' then
      select balance into v_bal from leave_balances
      where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = extract(year from r.start_date)::int
      for update;
      if v_bal is null or v_bal < r.days then
        raise exception 'Insufficient leave balance' using errcode = '55000';
      end if;
      update leave_balances set balance = balance - r.days
      where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = extract(year from r.start_date)::int;
    end if;
    insert into attendance (org_id, employee_id, date, status, source)
    select r.org_id, r.employee_id, w.d, 'leave', 'system' from leave_working_dates(r.org_id, r.start_date, r.end_date) as w(d)
    on conflict (employee_id, date) do update set status = 'leave', source = 'system';
    v_status := case when p_event = 'auto_approve' then 'auto_approved'::leave_status else 'approved'::leave_status end;
  end if;

  update leave_requests set status = v_status, decided_by = p_actor, decided_at = now(),
    decision_note = nullif(btrim(coalesce(p_note, '')), ''), auto_rule_id = coalesce(p_rule, auto_rule_id)
  where id = r.id;
  update action_tokens set revoked_at = now() where subject_id = r.id and used_at is null and revoked_at is null;
  perform append_audit(r.org_id, p_actor, 'leave_request', r.id, 'leave_' || v_status::text, null,
    jsonb_strip_nulls(jsonb_build_object('rule_id', p_rule, 'note', nullif(btrim(coalesce(p_note, '')), ''),
      'rule_name', (select name from policy_rules where id = p_rule))));
  return v_status;
end;
$$;

-- APR-1..4: submit, evaluate rules, auto-approve or assign. Actor = the signed-in employee.
create function public.submit_leave(p_type_code text, p_start date, p_end date, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := auth_org_id(); v_emp uuid := auth_employee_id();
  t leave_types; v_id uuid; ctx jsonb; pr policy_rules; matched policy_rules; v_approver uuid; v_via text;
begin
  if v_org is null or v_emp is null then raise exception 'Access denied' using errcode = '42501'; end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'End date must be on or after the start date' using errcode = '22023';
  end if;
  if p_start < ist_today() - 30 then raise exception 'Start date is more than 30 days in the past' using errcode = '22023'; end if;
  if p_end - p_start > 90 then raise exception 'A single request can cover at most 90 days' using errcode = '22023'; end if;
  select * into t from leave_types where org_id = v_org and code = p_type_code;
  if not found then raise exception 'Unknown leave type' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('leave:' || v_emp::text));
  if exists(select 1 from leave_requests where org_id = v_org and employee_id = v_emp
            and status not in ('rejected','cancelled') and start_date <= p_end and end_date >= p_start) then
    raise exception 'You already have a leave request covering some of these dates' using errcode = '55000';
  end if;
  ctx := leave_context(v_emp, t.id, p_start, p_end);
  if (ctx->>'days')::int = 0 then raise exception 'There are no working days in that range' using errcode = '22023'; end if;

  insert into leave_requests (org_id, employee_id, leave_type_id, start_date, end_date, days, reason, status)
  values (v_org, v_emp, t.id, p_start, p_end, (ctx->>'days')::numeric, nullif(btrim(coalesce(p_reason, '')), ''), 'submitted')
  returning id into v_id;
  perform append_audit(v_org, v_emp, 'leave_request', v_id, 'leave_submitted', null,
    jsonb_build_object('type', t.code, 'start', p_start, 'end', p_end, 'days', ctx->'days'));

  for pr in select * from policy_rules where org_id = v_org and coalesce(active, true)
            and policy_rule_valid(rule) order by priority, created_at loop
    if leave_rule_matches(pr.rule, ctx) then matched := pr; exit; end if;
  end loop;

  if matched.id is not null and matched.rule->>'action' = 'auto_approve'
     and (t.code = 'LOP' or ((ctx->>'balance') is not null and (ctx->>'balance')::numeric >= (ctx->>'days')::numeric)) then
    perform leave_apply_decision(v_id, 'auto_approve', null, null, matched.id);
    return jsonb_build_object('id', v_id, 'status', 'auto_approved', 'rule_id', matched.id, 'days', ctx->'days');
  end if;

  if matched.id is not null and matched.rule->>'action' = 'route_to_hr' then
    v_approver := leave_hr_fallback(v_org, v_emp); v_via := 'hr';
  else
    select approver, via into v_approver, v_via from leave_route(v_emp, ist_today());
  end if;
  if v_approver is null or v_approver = v_emp then
    raise exception 'No approver is available for this request' using errcode = '55000';
  end if;
  update leave_requests set status = 'pending', current_approver_id = v_approver, assigned_at = now(),
    sla_due_at = now() + interval '48 hours'
  where id = v_id;
  perform append_audit(v_org, v_emp, 'leave_request', v_id, 'leave_assigned', null,
    jsonb_build_object('approver_id', v_approver, 'via', v_via, 'level', 0, 'rule_id', matched.id));
  return jsonb_build_object('id', v_id, 'status', 'pending', 'approver_id', v_approver, 'via', v_via, 'days', ctx->'days');
end;
$$;

-- APR-6 from the signed-in UI: the current approver, or hr/admin; never the requester.
create function public.decide_leave(p_request uuid, p_decision text, p_note text) returns leave_status
language plpgsql security definer set search_path = public as $$
declare v_org uuid := auth_org_id(); v_actor uuid := auth_employee_id(); r leave_requests;
begin
  if v_org is null or v_actor is null then raise exception 'Access denied' using errcode = '42501'; end if;
  select * into r from leave_requests where id = p_request and org_id = v_org;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  if r.employee_id = v_actor then raise exception 'You cannot decide your own request' using errcode = '42501'; end if;
  if r.current_approver_id is distinct from v_actor and not has_role('hr','admin') then
    raise exception 'Only the current approver can decide this request' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then raise exception 'Unsupported decision' using errcode = '22023'; end if;
  return leave_apply_decision(p_request, case p_decision when 'approved' then 'approve' else 'reject' end, p_note, v_actor, null);
end;
$$;

-- APR-4 from a no-login link (service role only): the verified token's recipient must still be
-- the current approver. No hr/admin override here.
create function public.decide_leave_as(p_request uuid, p_decision text, p_note text, p_actor uuid) returns leave_status
language plpgsql security definer set search_path = public as $$
declare r leave_requests;
begin
  select * into r from leave_requests where id = p_request;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  if r.employee_id = p_actor then raise exception 'You cannot decide your own request' using errcode = '42501'; end if;
  if r.current_approver_id is distinct from p_actor then
    raise exception 'This link no longer belongs to the current approver' using errcode = '55000';
  end if;
  if p_decision not in ('approved','rejected') then raise exception 'Unsupported decision' using errcode = '22023'; end if;
  return leave_apply_decision(p_request, case p_decision when 'approved' then 'approve' else 'reject' end, p_note, p_actor, null);
end;
$$;

create function public.cancel_leave(p_request uuid) returns leave_status
language plpgsql security definer set search_path = public as $$
declare v_actor uuid := auth_employee_id(); r leave_requests;
begin
  select * into r from leave_requests where id = p_request and org_id = auth_org_id() for update;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  if r.employee_id is distinct from v_actor then raise exception 'Only the requester can cancel' using errcode = '42501'; end if;
  if r.status not in ('pending','escalated') then
    raise exception 'Only requests waiting for a decision can be cancelled' using errcode = '55000';
  end if;
  update leave_requests set status = 'cancelled' where id = r.id;
  update action_tokens set revoked_at = now() where subject_id = r.id and used_at is null and revoked_at is null;
  perform append_audit(r.org_id, v_actor, 'leave_request', r.id, 'leave_cancelled', null, null);
  return 'cancelled';
end;
$$;

-- APR-5 (service role, escalation job). Compare-and-set on the escalation level and assignment
-- time, with SKIP LOCKED, so two concurrent or repeated runs escalate a request at most once.
create function public.escalate_leave(p_request uuid, p_expected_level int, p_assigned_before timestamptz, p_new_approver uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare r leave_requests;
begin
  select * into r from leave_requests
  where id = p_request and status in ('pending','escalated') and coalesce(escalation_level, 0) = p_expected_level
    and assigned_at <= p_assigned_before
  for update skip locked;
  if not found then return false; end if;
  if p_new_approver is null or p_new_approver = r.employee_id then
    raise exception 'Escalation target must not be the requester' using errcode = '22023';
  end if;
  update action_tokens set revoked_at = now() where subject_id = r.id and used_at is null and revoked_at is null;
  update leave_requests set status = 'escalated', escalation_level = coalesce(escalation_level, 0) + 1,
    current_approver_id = p_new_approver, assigned_at = now(), reminder_sent_at = null,
    sla_due_at = now() + interval '48 hours'
  where id = r.id;
  perform append_audit(r.org_id, null, 'leave_request', r.id, 'leave_escalated', null,
    jsonb_build_object('from', r.current_approver_id, 'approver_id', p_new_approver, 'level', coalesce(r.escalation_level, 0) + 1));
  return true;
end;
$$;

-- APR-5 reminder: at most once per assignment (reset on escalation).
create function public.remind_leave(p_request uuid, p_assigned_before timestamptz) returns boolean
language plpgsql security definer set search_path = public as $$
declare r leave_requests;
begin
  update leave_requests set reminder_sent_at = now()
  where id = p_request and status in ('pending','escalated') and reminder_sent_at is null and assigned_at <= p_assigned_before
  returning * into r;
  if not found then return false; end if;
  perform append_audit(r.org_id, null, 'leave_request', r.id, 'leave_reminded', null,
    jsonb_build_object('approver_id', r.current_approver_id));
  return true;
end;
$$;

-- Managers (and hr/admin) delegate their approvals for a date range.
create function public.create_delegation(p_delegate uuid, p_start date, p_end date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := auth_org_id(); v_actor uuid := auth_employee_id(); v_id uuid;
begin
  if v_org is null or not has_role('manager','hr','admin') then raise exception 'Access denied' using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'End date must be on or after the start date' using errcode = '22023'; end if;
  if p_end < ist_today() then raise exception 'The delegation must not end in the past' using errcode = '22023'; end if;
  if p_delegate = v_actor or not exists(select 1 from employees where org_id = v_org and id = p_delegate and status = 'active') then
    raise exception 'Choose an active colleague as delegate' using errcode = '22023';
  end if;
  insert into delegations (org_id, approver_id, delegate_id, start_date, end_date)
  values (v_org, v_actor, p_delegate, p_start, p_end) returning id into v_id;
  perform append_audit(v_org, v_actor, 'delegation', v_id, 'delegation_created', null,
    jsonb_build_object('delegate_id', p_delegate, 'start', p_start, 'end', p_end));
  return v_id;
end;
$$;

-- Requests waiting for the caller (works for delegates and HR, whom RLS would not otherwise show).
create function public.my_pending_approvals()
returns table(id uuid, employee_id uuid, employee_name text, leave_type text, start_date date, end_date date,
              days numeric, reason text, status leave_status, escalation_level int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.employee_id, e.full_name, t.name, r.start_date, r.end_date, r.days, r.reason, r.status,
         coalesce(r.escalation_level, 0), r.created_at
  from leave_requests r join employees e on e.id = r.employee_id join leave_types t on t.id = r.leave_type_id
  where r.org_id = auth_org_id() and r.current_approver_id = auth_employee_id() and r.status in ('pending','escalated')
  order by r.created_at
$$;

-- APR-7 timeline from audit_log, for anyone who can see the request (or currently holds it).
create function public.leave_timeline(p_request uuid)
returns table(action text, at timestamptz, actor_name text, approver_name text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
declare r leave_requests;
begin
  select * into r from leave_requests where id = p_request and org_id = auth_org_id();
  if not found or not (r.employee_id = auth_employee_id() or r.current_approver_id = auth_employee_id()
     or has_role('hr','admin','payroll') or (has_role('manager') and is_manager_of(r.employee_id))) then
    return;
  end if;
  return query
  select a.action, a.created_at,
         (select full_name from employees where id = a.actor_id),
         (select full_name from employees where id = nullif(a.after->>'approver_id', '')::uuid),
         coalesce(a.after, '{}'::jsonb) - 'note'
           || case when a.action = 'leave_rejected' then jsonb_build_object('note', a.after->>'note') else '{}'::jsonb end
  from audit_log a
  where a.org_id = r.org_id and a.entity = 'leave_request' and a.entity_id = r.id
  order by a.id;
end;
$$;

revoke all on function public.ist_today() from public, anon;
grant execute on function public.ist_today() to authenticated, service_role;
do $$
declare f text;
begin
  foreach f in array array[
    'leave_working_dates(uuid, date, date)', 'leave_rule_matches(jsonb, jsonb)', 'leave_context(uuid, uuid, date, date)',
    'leave_hr_fallback(uuid, uuid)', 'leave_route(uuid, date)', 'leave_apply_decision(uuid, text, text, uuid, uuid)',
    'decide_leave_as(uuid, text, text, uuid)', 'escalate_leave(uuid, int, timestamptz, uuid)', 'remind_leave(uuid, timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'submit_leave(text, date, date, text)', 'decide_leave(uuid, text, text)', 'cancel_leave(uuid)',
    'create_delegation(uuid, date, date)', 'my_pending_approvals()', 'leave_timeline(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Every leave_requests change goes through the functions above (ADR-010). The 0005 policies let
-- hr/admin write the table directly, which skipped balance, attendance, token revocation and audit,
-- and let employees insert inert 'submitted' rows outside submit_leave.
drop policy leave_requests_insert_hr_admin on public.leave_requests;
drop policy leave_requests_update_hr_admin on public.leave_requests;
drop policy leave_requests_delete_hr_admin on public.leave_requests;
drop policy leave_requests_insert_self on public.leave_requests;
revoke insert, update, delete on public.leave_requests from authenticated;

-- Defence in depth: even privileged code cannot make a transition outside the spec table.
create function public.leave_requests_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'submitted' then
      raise exception 'A new leave request must start as submitted' using errcode = '23514';
    end if;
  elsif new.status is distinct from old.status and not (
      (old.status = 'submitted' and new.status in ('auto_approved','pending'))
      or (old.status in ('pending','escalated') and new.status in ('approved','rejected','escalated','cancelled'))) then
    raise exception 'A leave request cannot move from % to %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger leave_requests_guard before insert or update on public.leave_requests
for each row execute function public.leave_requests_guard();

revoke all on function public.policy_rule_valid(jsonb) from public, anon;
grant execute on function public.policy_rule_valid(jsonb) to authenticated, service_role;

