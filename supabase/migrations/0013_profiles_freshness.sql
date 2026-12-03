-- Phase 3: profiles, masking, change requests, freshness and nudges.

-- Change requests carry a keyed hash (so approval needs no decryption) and, for IFSC only
-- (not secret, stored plain on employee_sensitive), the plain new value.
alter table public.change_requests
  add column new_value_hash text,
  add column new_value_plain text,
  add constraint change_requests_field_check check (field_name in ('pan','aadhaar','bank_account','ifsc')),
  add constraint change_requests_plain_ifsc_only check (new_value_plain is null or field_name = 'ifsc');
-- HR sees the masked suffix of the requested value when deciding.
grant select (new_value_last4, new_value_plain) on public.change_requests to authenticated;

create index on public.change_requests (org_id, status);
create index on public.nudges (org_id, employee_id, sent_at desc);
create index on public.action_tokens (subject_id);

-- ---------------------------------------------------------------------------
-- Self-service edits: only these columns, only the caller's own record.
create function public.update_own_profile(changes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := auth_org_id();
  v_emp uuid := auth_employee_id();
  allowed text[] := array['phone','email','address','emergency_contact_name','emergency_contact_phone'];
  k text;
  cols text;
begin
  if v_org is null or v_emp is null then raise exception 'Access denied' using errcode = '42501'; end if;
  if changes is null or jsonb_typeof(changes) <> 'object' or changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(changes) loop
    if not (k = any(allowed)) then
      raise exception 'Field is not self-editable: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(changes->k) not in ('string','null') then
      raise exception 'Field value must be text: %', k using errcode = '22023';
    end if;
  end loop;
  select string_agg(quote_ident(x), ',') into cols from jsonb_object_keys(changes) x;
  execute format('update public.employees set (%s) = (select %s from jsonb_populate_record(null::public.employees, $1)) where org_id = $2 and id = $3',
    cols, cols) using changes, v_org, v_emp;
  insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
  select v_org, v_emp, x, 'self_service', null, 'high', now() from jsonb_object_keys(changes) x
  on conflict (employee_id, field_name) do update
    set source = excluded.source, source_ref = null, confidence = 'high', verified_at = excluded.verified_at;
  perform append_audit(v_org, v_emp, 'employee', v_emp, 'self_update', null,
    jsonb_build_object('fields', (select jsonb_agg(x order by x) from jsonb_object_keys(changes) x)));
end;
$$;
revoke all on function public.update_own_profile(jsonb) from public, anon;
grant execute on function public.update_own_profile(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- HR/admin edits of non-sensitive fields. Security invoker: the employees UPDATE policy applies.
create function public.hr_update_employee(p_employee uuid, p_changes jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_org uuid := require_ingest_role();
  allowed text[] := array['full_name','email','phone','date_of_birth','gender','designation','location',
    'department_id','manager_id','date_of_joining','address','emergency_contact_name','emergency_contact_phone'];
  k text;
  cols text;
begin
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes given' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_changes) loop
    if not (k = any(allowed)) then raise exception 'Field is not editable here: %', k using errcode = '22023'; end if;
  end loop;
  if not exists(select 1 from employees where org_id = v_org and id = p_employee) then
    raise exception 'Employee not found' using errcode = 'P0002';
  end if;
  select string_agg(quote_ident(x), ',') into cols from jsonb_object_keys(p_changes) x;
  execute format('update public.employees set (%s) = (select %s from jsonb_populate_record(null::public.employees, $1)) where org_id = $2 and id = $3',
    cols, cols) using p_changes, v_org, p_employee;
  insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
  select v_org, p_employee,
         case x when 'department_id' then 'department' when 'manager_id' then 'manager' else x end,
         'hr_edit', null, 'high', now()
  from jsonb_object_keys(p_changes) x
  on conflict (employee_id, field_name) do update
    set source = excluded.source, source_ref = null, confidence = 'high', verified_at = excluded.verified_at;
  perform append_audit_self('employee', p_employee, 'hr_update', null,
    jsonb_build_object('fields', (select jsonb_agg(x order by x) from jsonb_object_keys(p_changes) x)));
end;
$$;
revoke all on function public.hr_update_employee(uuid, jsonb) from public, anon;
grant execute on function public.hr_update_employee(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Profile view log + masked identifiers. Writes exactly one access_log row ('*masked*') whenever
-- the viewer is not the subject: 'view' for anyone allowed to see the profile (including a
-- manager viewing a report, who gets no identifiers back), 'denied' otherwise.
-- Masked identifiers are returned only to self, hr, admin and payroll.
create function public.profile_masked(target uuid)
returns table(pan_last4 text, aadhaar_last4 text, bank_account_last4 text, ifsc text)
language plpgsql security definer set search_path = public as $$
declare
  tenant uuid := auth_org_id();
  actor uuid := auth_employee_id();
  can_view boolean;
  allowed boolean;
begin
  if tenant is null or not exists(select 1 from employees where org_id = tenant and id = target) then return; end if;
  allowed := actor = target or has_role('hr','admin','payroll');
  can_view := allowed or (has_role('manager') and is_manager_of(target));
  if actor is distinct from target then
    perform append_access(tenant, actor, target, '*masked*',
      case when can_view then 'view'::access_action else 'denied'::access_action end, null);
  end if;
  if allowed then
    return query select s.pan_last4, s.aadhaar_last4, s.bank_account_last4, s.ifsc
      from employee_sensitive s where s.org_id = tenant and s.employee_id = target;
  end if;
end;
$$;
revoke all on function public.profile_masked(uuid) from public, anon;
grant execute on function public.profile_masked(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Freshness inputs: one row per tracked field that has a value, with its verified_at.
-- No values, sources or identifiers are returned.
create function public.freshness_inputs(p_org uuid, p_ids uuid[])
returns table(employee_id uuid, full_name text, status employee_status, field_name text, verified_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.full_name, e.status, f.field_name, p.verified_at
  from employees e
  left join employee_sensitive s on s.org_id = e.org_id and s.employee_id = e.id
  cross join lateral (values
    ('full_name', e.full_name is not null), ('email', e.email is not null), ('phone', e.phone is not null),
    ('date_of_birth', e.date_of_birth is not null), ('department', e.department_id is not null),
    ('designation', e.designation is not null), ('location', e.location is not null),
    ('date_of_joining', e.date_of_joining is not null), ('address', e.address is not null),
    ('emergency_contact_name', e.emergency_contact_name is not null),
    ('emergency_contact_phone', e.emergency_contact_phone is not null),
    ('pan', s.pan_enc is not null), ('aadhaar', s.aadhaar_enc is not null),
    ('bank_account', s.bank_account_enc is not null), ('ifsc', s.ifsc is not null)
  ) as f(field_name, present)
  left join field_provenance p on p.org_id = e.org_id and p.employee_id = e.id and p.field_name = f.field_name
  where e.org_id = p_org and f.present and (p_ids is null or e.id = any(p_ids));
$$;
revoke all on function public.freshness_inputs(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.freshness_inputs(uuid, uuid[]) to service_role;

-- The same, for signed-in users: only employees the caller may see.
create function public.employee_freshness_inputs(p_ids uuid[])
returns table(employee_id uuid, full_name text, status employee_status, field_name text, verified_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare tenant uuid := auth_org_id(); visible uuid[];
begin
  if tenant is null then return; end if;
  select array_agg(e.id) into visible from employees e
  where e.org_id = tenant and (p_ids is null or e.id = any(p_ids))
    and (e.id = auth_employee_id() or has_role('hr','admin','payroll') or (has_role('manager') and e.manager_id = auth_employee_id()));
  if visible is null then return; end if;
  return query select * from freshness_inputs(tenant, visible);
end;
$$;
revoke all on function public.employee_freshness_inputs(uuid[]) from public, anon;
grant execute on function public.employee_freshness_inputs(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Sensitive change requests (FRS-5). Signed-in employees create their own; the service role
-- (no-login nudge links) may create one for the token's recipient.
create function public.create_change_request(
  p_employee uuid, p_field text, p_enc text, p_last4 text, p_hash text, p_plain text, p_via source_type)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_id uuid; is_service boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if is_service then
    select org_id into v_org from employees where id = p_employee;
  else
    if auth_employee_id() is distinct from p_employee then raise exception 'Access denied' using errcode = '42501'; end if;
    v_org := auth_org_id();
  end if;
  if v_org is null then raise exception 'Employee not found' using errcode = 'P0002'; end if;
  if p_field not in ('pan','aadhaar','bank_account','ifsc') then raise exception 'Unsupported field' using errcode = '22023'; end if;
  if exists(select 1 from change_requests where org_id = v_org and employee_id = p_employee and field_name = p_field and status = 'pending') then
    raise exception 'A change for this field is already waiting for HR' using errcode = '55000';
  end if;
  insert into change_requests (org_id, employee_id, field_name, new_value_enc, new_value_last4, new_value_hash, new_value_plain, status, requested_via)
  values (v_org, p_employee, p_field, p_enc, p_last4, p_hash, p_plain, 'pending', p_via)
  returning id into v_id;
  perform append_audit(v_org, p_employee, 'change_request', v_id, 'change_requested', null,
    jsonb_build_object('field', p_field, 'via', p_via));
  return v_id;
end;
$$;
revoke all on function public.create_change_request(uuid, text, text, text, text, text, source_type) from public, anon;
grant execute on function public.create_change_request(uuid, text, text, text, text, text, source_type) to authenticated, service_role;

-- The stored request value, for the server-side integrity check before approval (hr/admin).
-- Returns ciphertext to the server only; the read is written to access_log.
create function public.change_request_payload(p_id uuid)
returns table(employee uuid, field text, enc text, last4 text, hash text, plain text, status change_status)
language plpgsql security definer set search_path = public as $$
declare v_org uuid := require_ingest_role(); cr change_requests;
begin
  select * into cr from change_requests c where c.org_id = v_org and c.id = p_id;
  if not found then raise exception 'Change request not found' using errcode = 'P0002'; end if;
  perform append_access(v_org, auth_employee_id(), cr.employee_id, cr.field_name, 'view', 'change request integrity check');
  return query select cr.employee_id, cr.field_name, cr.new_value_enc, cr.new_value_last4, cr.new_value_hash, cr.new_value_plain, cr.status;
end;
$$;
revoke all on function public.change_request_payload(uuid) from public, anon;
grant execute on function public.change_request_payload(uuid) to authenticated;

-- HR/admin approve or reject. Approval copies ciphertext, last4 and hash (verified by the server
-- in src/lib/crypto before approval), so nothing is decrypted here.
create function public.decide_change_request(p_id uuid, p_decision text)
returns table(out_employee_id uuid, out_field_name text) language plpgsql security definer set search_path = public as $$
declare v_org uuid := require_ingest_role(); cr change_requests;
begin
  if p_decision not in ('approved','rejected') then raise exception 'Unsupported decision' using errcode = '22023'; end if;
  select * into cr from change_requests c where c.org_id = v_org and c.id = p_id for update;
  if not found then raise exception 'Change request not found' using errcode = 'P0002'; end if;
  if cr.status <> 'pending' then raise exception 'This change request was already decided' using errcode = '55000'; end if;
  if p_decision = 'approved' then
    insert into employee_sensitive (employee_id, org_id) values (cr.employee_id, v_org) on conflict (employee_id) do nothing;
    if cr.field_name = 'pan' then
      update employee_sensitive s set pan_enc = cr.new_value_enc, pan_last4 = cr.new_value_last4, pan_hash = cr.new_value_hash
      where s.org_id = v_org and s.employee_id = cr.employee_id;
    elsif cr.field_name = 'aadhaar' then
      update employee_sensitive s set aadhaar_enc = cr.new_value_enc, aadhaar_last4 = cr.new_value_last4
      where s.org_id = v_org and s.employee_id = cr.employee_id;
    elsif cr.field_name = 'bank_account' then
      update employee_sensitive s set bank_account_enc = cr.new_value_enc, bank_account_last4 = cr.new_value_last4,
        bank_account_hash = cr.new_value_hash
      where s.org_id = v_org and s.employee_id = cr.employee_id;
    else
      update employee_sensitive s set ifsc = cr.new_value_plain where s.org_id = v_org and s.employee_id = cr.employee_id;
    end if;
    insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
    values (v_org, cr.employee_id, cr.field_name, coalesce(cr.requested_via, 'self_service'),
            jsonb_build_object('change_request_id', cr.id), 'high', now())
    on conflict (employee_id, field_name) do update
      set source = excluded.source, source_ref = excluded.source_ref, confidence = 'high', verified_at = excluded.verified_at;
  end if;
  update change_requests c set status = p_decision::change_status, decided_by = auth_employee_id(), decided_at = now()
  where c.id = cr.id;
  perform append_audit_self('change_request', cr.id, 'change_request_' || p_decision, null,
    jsonb_build_object('field', cr.field_name, 'employee_id', cr.employee_id));
  return query select cr.employee_id, cr.field_name;
end;
$$;
revoke all on function public.decide_change_request(uuid, text) from public, anon;
grant execute on function public.decide_change_request(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A nudge response from a no-login link, applied atomically (service role only; the caller has
-- already verified and consumed the token). Actor in audit_log = the recipient employee.
create function public.apply_nudge_response(p_nudge uuid, p_choice text, p_value text, p_change jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare n nudges; v_status text; v_cr uuid;
begin
  select * into n from nudges where id = p_nudge for update;
  if not found then raise exception 'Nudge not found' using errcode = 'P0002'; end if;
  if n.status <> 'sent' then raise exception 'This nudge was already answered' using errcode = '55000'; end if;
  if p_choice = 'confirm' then
    insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
    values (n.org_id, n.employee_id, n.field_name, 'nudge', jsonb_build_object('nudge_id', n.id), 'high', now())
    on conflict (employee_id, field_name) do update
      set source = 'nudge', confidence = 'high', verified_at = excluded.verified_at;
    v_status := 'confirmed';
  elsif p_choice = 'update' and n.field_name in ('phone','email','address','emergency_contact_name','emergency_contact_phone') then
    if p_value is null or length(trim(p_value)) = 0 then raise exception 'A new value is required' using errcode = '22023'; end if;
    execute format('update public.employees set (%1$I) = (select %1$I from jsonb_populate_record(null::public.employees, $1)) where org_id = $2 and id = $3',
      n.field_name) using jsonb_build_object(n.field_name, p_value), n.org_id, n.employee_id;
    insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
    values (n.org_id, n.employee_id, n.field_name, 'nudge', jsonb_build_object('nudge_id', n.id), 'high', now())
    on conflict (employee_id, field_name) do update
      set source = 'nudge', source_ref = excluded.source_ref, confidence = 'high', verified_at = excluded.verified_at;
    v_status := 'updated';
  elsif p_choice = 'update' and n.field_name in ('pan','aadhaar','bank_account','ifsc') then
    if p_change is null then raise exception 'A new value is required' using errcode = '22023'; end if;
    v_cr := create_change_request(n.employee_id, n.field_name, p_change->>'enc', p_change->>'last4',
      p_change->>'hash', p_change->>'plain', 'nudge');
    v_status := 'updated';
  else
    raise exception 'Unsupported choice' using errcode = '22023';
  end if;
  update nudges set status = v_status, responded_at = now() where id = n.id;
  perform append_audit(n.org_id, n.employee_id, 'nudge', n.id, 'nudge_' || v_status, null,
    jsonb_build_object('field', n.field_name, 'change_request_id', v_cr));
  return v_status;
end;
$$;
revoke all on function public.apply_nudge_response(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_nudge_response(uuid, text, text, jsonb) to service_role;
