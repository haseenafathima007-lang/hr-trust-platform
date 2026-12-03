-- Phase 6: visible privacy (PRV-3..PRV-6).
--   * Denied attempts caught by the application guard (src/lib/auth/guard.ts) are logged through
--     log_denied_access(), service role only, called from src/lib/audit after Supabase Auth has
--     verified the user, so a browser cannot write fake "blocked" rows.
--   * Who viewed my data: subject_access_log() / subject_access_summary() return the subject's own
--     log with actor names and roles, which RLS on employees/profiles would otherwise hide.
--   * Offboarding: offboard_employee() (HR/admin) schedules; the daily job revokes access on the exit
--     date and anonymizes personal data after the retention period. audit_log and access_log rows are
--     never deleted or changed.
-- profiles.disabled already exists (0002); auth_org_id()/auth_role()/auth_employee_id() ignore
-- disabled profiles, so the middleware and getSession() already reject them.

-- ---------------------------------------------------------------------------
-- PRV-3: denied attempts from the application guard.
create function public.log_denied_access(p_user uuid, p_subject uuid, p_field text, p_reason text)
returns bigint language plpgsql security definer set search_path = public as $$
declare a profiles; v_subject uuid;
begin
  select * into a from profiles where id = p_user;
  if not found or a.employee_id is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_field is null or length(p_field) = 0 or length(p_field) > 100 then
    raise exception 'Invalid field' using errcode = '22023';
  end if;
  -- Unknown or other-tenant ids are logged without a subject, so the row never confirms they exist.
  select id into v_subject from employees where org_id = a.org_id and id = p_subject;
  return append_access(a.org_id, a.employee_id, v_subject, p_field, 'denied', left(p_reason, 500));
end;
$$;
revoke all on function public.log_denied_access(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.log_denied_access(uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- PRV-4: Who viewed my data. The subject (self) or HR/admin only; everyone else gets 42501.
create function public.require_access_log_reader(p_subject uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := auth_org_id();
begin
  if v_org is null or not (p_subject = auth_employee_id() or has_role('hr','admin')) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- Newest first, keyset-paged by id. p_filter: all | view | reveal | export | denied.
-- actor_role is the actor's current role (roles are not stored on log rows).
create function public.subject_access_log(p_subject uuid, p_filter text default 'all', p_limit int default 50, p_before bigint default null)
returns table(id bigint, created_at timestamptz, actor_name text, actor_role app_role, field_name text, action access_action, reason text)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_access_log_reader(p_subject);
begin
  if p_filter not in ('all','view','reveal','export','denied') then
    raise exception 'Invalid filter' using errcode = '22023';
  end if;
  return query
  select l.id, l.created_at, e.full_name, p.role, l.field_name, l.action, l.reason
  from access_log l
  left join employees e on e.org_id = l.org_id and e.id = l.actor_id
  left join profiles p on p.org_id = l.org_id and p.employee_id = l.actor_id
  where l.org_id = v_org and l.subject_employee_id = p_subject
    and (p_filter = 'all' or l.action::text = p_filter)
    and (p_before is null or l.id < p_before)
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create function public.subject_access_summary(p_subject uuid, p_since timestamptz)
returns table(views bigint, reveals bigint, exports bigint, denied bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_access_log_reader(p_subject);
begin
  return query
  select count(*) filter (where l.action = 'view'), count(*) filter (where l.action = 'reveal'),
         count(*) filter (where l.action = 'export'), count(*) filter (where l.action = 'denied')
  from access_log l
  where l.org_id = v_org and l.subject_employee_id = p_subject and l.created_at >= p_since;
end;
$$;

-- ---------------------------------------------------------------------------
-- PRV-5: offboarding. Changes go through offboard_employee() only (audited).
alter table public.offboarding
  add column payroll_retain_until date,
  add column scheduled_by uuid,
  add column created_at timestamptz not null default now(),
  add constraint offboarding_scheduled_by_fkey foreign key (org_id, scheduled_by) references public.employees(org_id, id),
  add constraint offboarding_dates_check check (
    (anonymize_after is null or anonymize_after >= exit_date)
    and (payroll_retain_until is null or payroll_retain_until >= exit_date));

drop policy offboarding_insert_hr_admin on public.offboarding;
drop policy offboarding_update_hr_admin on public.offboarding;
drop policy offboarding_delete_hr_admin on public.offboarding;
revoke insert, update, delete on public.offboarding from authenticated;

-- Retention dates are computed by the caller from organizations.settings.retention
-- (src/lib/privacy/retention.ts) and checked here.
create function public.offboard_employee(p_employee uuid, p_exit date, p_anonymize_after date, p_payroll_until date)
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid := auth_org_id(); v_actor uuid := auth_employee_id(); e employees; o offboarding;
begin
  if v_org is null or not has_role('hr','admin') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select * into e from employees where org_id = v_org and id = p_employee for update;
  if not found then raise exception 'Employee not found' using errcode = 'P0002'; end if;
  if p_employee = v_actor then
    raise exception 'You cannot offboard yourself' using errcode = '22023';
  end if;
  if p_exit is null or p_anonymize_after is null or p_payroll_until is null then
    raise exception 'Exit date and retention dates are required' using errcode = '22023';
  end if;
  if e.date_of_joining is not null and p_exit < e.date_of_joining then
    raise exception 'The exit date is before the joining date' using errcode = '22023';
  end if;
  if p_anonymize_after < p_exit or p_payroll_until < p_exit then
    raise exception 'Retention dates must be on or after the exit date' using errcode = '22023';
  end if;
  select * into o from offboarding where org_id = v_org and employee_id = p_employee for update;
  if found and o.access_revoked_at is not null then
    raise exception 'This employee has already been offboarded' using errcode = '55000';
  end if;
  update employees set date_of_exit = p_exit where org_id = v_org and id = p_employee;
  insert into offboarding (employee_id, org_id, exit_date, anonymize_after, payroll_retain_until, scheduled_by)
  values (p_employee, v_org, p_exit, p_anonymize_after, p_payroll_until, v_actor)
  on conflict (employee_id) do update
    set exit_date = excluded.exit_date, anonymize_after = excluded.anonymize_after,
        payroll_retain_until = excluded.payroll_retain_until, scheduled_by = excluded.scheduled_by;
  perform append_audit(v_org, v_actor, 'employee', p_employee, 'offboarding_scheduled',
    jsonb_build_object('date_of_exit', e.date_of_exit, 'exit_date', o.exit_date),
    jsonb_build_object('exit_date', p_exit, 'anonymize_after', p_anonymize_after, 'payroll_retain_until', p_payroll_until));
end;
$$;

-- Job step 1, on or after the exit date: status 'exited', revoke action tokens (as recipient and as
-- subject, including tokens for the employee's leave requests), downgrade and disable the login,
-- delete its auth sessions (refresh tokens cascade), stamp access_revoked_at, audit-log.
-- Returns false when nothing is due (idempotent). Service role only (src/jobs/offboarding.ts).
create function public.offboarding_revoke_access(p_employee uuid, p_today date)
returns boolean language plpgsql security definer set search_path = public as $$
declare o offboarding; v_users uuid[]; v_tokens int;
begin
  select * into o from offboarding where employee_id = p_employee for update;
  if not found or o.access_revoked_at is not null or o.exit_date > p_today then return false; end if;
  update employees set status = 'exited', date_of_exit = coalesce(date_of_exit, o.exit_date)
  where org_id = o.org_id and id = p_employee;
  update action_tokens set revoked_at = now()
  where org_id = o.org_id and revoked_at is null
    and (recipient_employee_id = p_employee or subject_id = p_employee
         or subject_id in (select r.id from leave_requests r where r.org_id = o.org_id and r.employee_id = p_employee));
  get diagnostics v_tokens = row_count;
  select coalesce(array_agg(id), '{}') into v_users from profiles where org_id = o.org_id and employee_id = p_employee;
  update profiles set role = 'employee', disabled = true where org_id = o.org_id and employee_id = p_employee;
  delete from auth.sessions where user_id = any(v_users);
  update offboarding set access_revoked_at = now() where employee_id = p_employee;
  perform append_audit(o.org_id, null, 'employee', p_employee, 'offboarding_access_revoked', null,
    jsonb_build_object('exit_date', o.exit_date, 'tokens_revoked', v_tokens, 'logins_disabled', coalesce(array_length(v_users, 1), 0)));
  return true;
end;
$$;

-- Job step 2, after anonymize_after: replace personal fields, drop identifiers except the keyed bank
-- hash (payroll retention), and clear copies of personal values in change requests, import rows,
-- merge snapshots and notifications sent to the employee. Leave, attendance and salary rows stay
-- linked by id; audit_log and access_log are never touched. Returns false when nothing is due.
create function public.offboarding_anonymize(p_employee uuid, p_today date)
returns boolean language plpgsql security definer set search_path = public as $$
declare o offboarding;
begin
  select * into o from offboarding where employee_id = p_employee for update;
  if not found or o.anonymized_at is not null or o.access_revoked_at is null
     or o.anonymize_after is null or o.anonymize_after > p_today then
    return false;
  end if;
  update employees set full_name = 'Former employee ' || left(p_employee::text, 8),
    email = null, phone = null, address = null, date_of_birth = null, gender = null,
    emergency_contact_name = null, emergency_contact_phone = null
  where org_id = o.org_id and id = p_employee;
  update employee_sensitive set pan_enc = null, pan_last4 = null, pan_hash = null,
    aadhaar_enc = null, aadhaar_last4 = null, bank_account_enc = null, bank_account_last4 = null, ifsc = null
  where org_id = o.org_id and employee_id = p_employee;
  update change_requests set new_value_enc = null, new_value_last4 = null, new_value_hash = null, new_value_plain = null
  where org_id = o.org_id and employee_id = p_employee;
  update import_rows set raw = null, normalized = null
  where org_id = o.org_id and matched_employee_id = p_employee;
  update merge_log set before = null, after = null
  where org_id = o.org_id and employee_id = p_employee;
  update notifications set subject = null, body = null, link_url = null
  where org_id = o.org_id and recipient_employee_id = p_employee;
  update offboarding set anonymized_at = now() where employee_id = p_employee;
  perform append_audit(o.org_id, null, 'employee', p_employee, 'employee_anonymized', null,
    jsonb_build_object('anonymize_after', o.anonymize_after,
      'cleared', jsonb_build_array('full_name','email','phone','address','date_of_birth','gender','emergency_contact',
                                   'pan','aadhaar','bank_account','ifsc','change_request_values','import_row_values',
                                   'merge_snapshots','notification_text'),
      'kept', jsonb_build_array('bank_account_hash','leave','attendance','salary_records','audit_log','access_log')));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Exit hardening (Phase 6 verification B1): nobody who has left keeps approval access.
-- Active = an active employee whose login (if any) is not disabled. Approvers and action-link
-- recipients must be active.
create function public.employee_active(p_org uuid, p_employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from employees e where e.org_id = p_org and e.id = p_employee and e.status = 'active')
     and not exists(select 1 from profiles p where p.org_id = p_org and p.employee_id = p_employee and p.disabled)
$$;

-- APR-3 routing (replaces 0014): skip a delegate or manager who has left; fall back to HR.
-- Mirrors routing.ts resolveApprover. Never returns the requester.
create or replace function public.leave_route(p_employee uuid, p_date date)
returns table(approver uuid, via text) language plpgsql stable security definer set search_path = public as $$
declare e employees; v_delegate uuid;
begin
  select * into e from employees where id = p_employee;
  if e.manager_id is null or e.manager_id = e.id then
    return query select leave_hr_fallback(e.org_id, e.id), 'hr'::text; return;
  end if;
  select d.delegate_id into v_delegate from delegations d
  where d.org_id = e.org_id and d.approver_id = e.manager_id and p_date between d.start_date and d.end_date
    and d.delegate_id <> e.id and employee_active(e.org_id, d.delegate_id)
  order by d.start_date desc, d.id limit 1;
  if v_delegate is not null then return query select v_delegate, 'delegate'::text; return; end if;
  if not employee_active(e.org_id, e.manager_id) then
    return query select leave_hr_fallback(e.org_id, e.id), 'hr'::text; return;
  end if;
  return query select e.manager_id, 'manager'::text;
end;
$$;

-- Job step 1b: requests waiting on the leaver move to the next approver now, not at escalation.
-- Returns the moved request ids so the job can send the new approver fresh links. Idempotent.
create function public.offboarding_reroute_approvals(p_employee uuid)
returns setof uuid language plpgsql security definer set search_path = public as $$
declare r leave_requests; v_to uuid; v_via text;
begin
  for r in select * from leave_requests
           where current_approver_id = p_employee and status in ('pending','escalated') for update loop
    select approver, via into v_to, v_via from leave_route(r.employee_id, ist_today());
    if v_to is null or v_to = p_employee or v_to = r.employee_id then continue; end if;
    update action_tokens set revoked_at = now() where subject_id = r.id and used_at is null and revoked_at is null;
    update leave_requests set current_approver_id = v_to, assigned_at = now(), reminder_sent_at = null,
      sla_due_at = now() + interval '48 hours'
    where id = r.id;
    perform append_audit(r.org_id, null, 'leave_request', r.id, 'leave_rerouted', null,
      jsonb_build_object('from', p_employee, 'approver_id', v_to, 'via', v_via, 'reason', 'approver offboarded'));
    return next r.id;
  end loop;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'require_access_log_reader(uuid)', 'subject_access_log(uuid, text, integer, bigint)',
    'subject_access_summary(uuid, timestamptz)', 'offboard_employee(uuid, date, date, date)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['offboarding_revoke_access(uuid, date)', 'offboarding_anonymize(uuid, date)',
                          'offboarding_reroute_approvals(uuid)', 'employee_active(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
