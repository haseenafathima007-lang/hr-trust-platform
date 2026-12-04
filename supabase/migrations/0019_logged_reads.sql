-- Phase 8 security review (F2): no signed-in role can read another employee's contact or private
-- details without the read appearing in that employee's access log.
--
--   * email and phone are no longer granted on employees; profiles read them through
--     profile_details(), which writes one access_log row ('profile') for anyone but the subject.
--   * employee_private_details() now logs too ('private_details').
--   * The ingestion readers that return whole records (snapshot, candidates, row payloads) are
--     service-role only, called from src/lib/audit after Supabase Auth verifies the user, so a
--     browser session cannot call them directly. This also stops them returning ciphertext to the
--     browser. Internal calls from ingest_apply/undo_merge run as the function owner and still work.
--   * Managers are resolved from import rows by email through ingest_employee_ids_by_email(), which
--     returns only ids for the emails the caller already has.

-- ---------------------------------------------------------------------------
-- Profiles
create function public.profile_details(target uuid)
returns table(email text, phone text, date_of_birth date, gender text, address text,
              emergency_contact_name text, emergency_contact_phone text)
language plpgsql security definer set search_path = public as $$
declare
  tenant uuid := auth_org_id();
  actor uuid := auth_employee_id();
  e employees;
  is_self boolean;
  sees_private boolean;
  sees_contact boolean;
begin
  if tenant is null then return; end if;
  select * into e from employees where org_id = tenant and id = target;
  if not found then return; end if;
  is_self := actor = target;
  sees_private := is_self or has_role('hr','admin');
  sees_contact := sees_private or has_role('payroll') or (has_role('manager') and is_manager_of(target));
  if not is_self then
    perform append_access(tenant, actor, target, 'profile',
      case when sees_contact then 'view'::access_action else 'denied'::access_action end, null);
  end if;
  -- Returning zero rows on denial keeps the denial row (raising would roll it back).
  if not sees_contact then return; end if;
  return query select e.email, e.phone,
    case when sees_private then e.date_of_birth end,
    case when sees_private then e.gender end,
    case when sees_private then e.address end,
    case when sees_private then e.emergency_contact_name end,
    case when sees_private then e.emergency_contact_phone end;
end;
$$;
revoke all on function public.profile_details(uuid) from public, anon;
grant execute on function public.profile_details(uuid) to authenticated;

-- Same result as before (0003), now logged for anyone but the subject.
create or replace function public.employee_private_details(target uuid)
returns table(date_of_birth date, gender text, address text, emergency_contact_name text, emergency_contact_phone text)
language plpgsql volatile security definer set search_path = public as $$
declare tenant uuid := auth_org_id(); actor uuid := auth_employee_id(); e employees;
begin
  if tenant is null then return; end if;
  select * into e from employees where org_id = tenant and id = target;
  if not found then return; end if;
  if not (has_role('hr','admin') or (has_role('employee','manager') and e.id = actor)) then return; end if;
  if actor is distinct from target then
    perform append_access(tenant, actor, target, 'private_details', 'view', null);
  end if;
  return query select e.date_of_birth, e.gender, e.address, e.emergency_contact_name, e.emergency_contact_phone;
end;
$$;

revoke select (email, phone) on public.employees from authenticated;

-- ---------------------------------------------------------------------------
-- Ingestion readers: service role only.
create function public.ingest_operator(p_user uuid) returns profiles
language plpgsql stable security definer set search_path = public as $$
declare a profiles;
begin
  select * into a from profiles where id = p_user;
  if not found or a.disabled or a.employee_id is null or a.role not in ('hr','admin') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return a;
end;
$$;

create function public.ingest_employee_snapshot_for(p_user uuid, p_employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := ingest_operator(p_user); result jsonb;
begin
  select jsonb_build_object(
    'employee', to_jsonb(e) - 'created_at' - 'updated_at',
    'sensitive', (select to_jsonb(s) - 'updated_at' from employee_sensitive s
                  where s.org_id = a.org_id and s.employee_id = e.id),
    'provenance', coalesce((select jsonb_agg(to_jsonb(f) order by f.field_name) from field_provenance f
                            where f.org_id = a.org_id and f.employee_id = e.id), '[]'::jsonb))
  into result from employees e where e.org_id = a.org_id and e.id = p_employee;
  return result;
end;
$$;

create function public.ingest_candidates_for(p_user uuid,
  p_emails text[], p_phones text[], p_codes text[], p_pan_hashes text[], p_bank_hashes text[], p_dobs date[])
returns table(id uuid, employee_code text, full_name text, email text, phone text, date_of_birth date,
              pan_hash text, bank_account_hash text)
language plpgsql stable security definer set search_path = public as $$
declare a profiles := ingest_operator(p_user);
begin
  return query
  select e.id, e.employee_code, e.full_name, e.email, e.phone, e.date_of_birth, s.pan_hash, s.bank_account_hash
  from employees e
  left join employee_sensitive s on s.org_id = e.org_id and s.employee_id = e.id
  where e.org_id = a.org_id and (
    e.email = any(p_emails) or e.phone = any(p_phones) or e.employee_code = any(p_codes)
    or s.pan_hash = any(p_pan_hashes) or s.bank_account_hash = any(p_bank_hashes)
    or e.date_of_birth = any(p_dobs))
  limit 5000;
end;
$$;

create function public.ingest_row_payload_for(p_user uuid, p_rows uuid[])
returns table(id uuid, batch_id uuid, file_id uuid, row_number integer, normalized jsonb, cluster_key text, status row_status)
language plpgsql stable security definer set search_path = public as $$
declare a profiles := ingest_operator(p_user);
begin
  return query
  select r.id, r.batch_id, r.file_id, r.row_number, r.normalized, r.cluster_key, r.status
  from import_rows r where r.org_id = a.org_id and r.id = any(p_rows);
end;
$$;

-- Ids for emails the caller already holds (manager_email in import rows). No other columns.
create function public.ingest_employee_ids_by_email(p_emails text[])
returns table(id uuid, email text)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_ingest_role();
begin
  return query select e.id, e.email from employees e
  where e.org_id = v_org and e.email = any(p_emails) limit 5000;
end;
$$;

revoke all on function public.ingest_employee_snapshot(uuid) from public, anon, authenticated;

-- ingest_apply() and undo_merge() are SECURITY INVOKER and snapshot employees for merge_log. The
-- snapshot function stays executable for them but answers only when they set a transaction-local
-- flag first, so a browser session cannot read whole records through it (set_config is not exposed).
create or replace function public.ingest_employee_snapshot(p_employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_ingest_role(); result jsonb;
begin
  -- Only inside ingest_apply()/undo_merge(); direct calls from a session are refused (0019).
  if coalesce(current_setting('hrtrust.internal_snapshot', true), '') <> 'on' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'employee', to_jsonb(e) - 'created_at' - 'updated_at',
    'sensitive', (select to_jsonb(s) - 'updated_at' from employee_sensitive s
                  where s.org_id = v_org and s.employee_id = e.id),
    'provenance', coalesce((select jsonb_agg(to_jsonb(f) order by f.field_name) from field_provenance f
                            where f.org_id = v_org and f.employee_id = e.id), '[]'::jsonb))
  into result from employees e where e.org_id = v_org and e.id = p_employee;
  return result;
end;
$$;

create or replace function public.ingest_apply(p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_org uuid := require_ingest_role();
  v_actor uuid := auth_employee_id();
  v_kind text := p->>'kind';
  v_emp uuid := nullif(p->>'employee_id', '')::uuid;
  v_before jsonb;
  v_after jsonb;
  r jsonb;
  v_row_ids jsonb := coalesce((select jsonb_agg(x->'id') from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) x), '[]'::jsonb);
begin
  -- Lets ingest_employee_snapshot() answer inside this transaction only (0019).
  perform set_config('hrtrust.internal_snapshot', 'on', true);
  if v_kind not in ('create','auto_link','link','review','discard') then
    raise exception 'Unsupported kind' using errcode = '22023';
  end if;

  if v_kind in ('create','auto_link','link') then
    if v_emp is null then raise exception 'Employee required' using errcode = '22023'; end if;
    if v_kind = 'create' then
      perform ingest_write('employees', 'insert', v_emp, p->'employee');
    else
      v_before := ingest_employee_snapshot(v_emp);
      if v_before is null then raise exception 'Employee not found' using errcode = 'P0002'; end if;
      perform ingest_write('employees', 'update', v_emp, p->'employee');
    end if;

    if p->'sensitive' is not null and p->'sensitive' <> '{}'::jsonb then
      if exists(select 1 from employee_sensitive where org_id = v_org and employee_id = v_emp) then
        perform ingest_write('employee_sensitive', 'update', v_emp, p->'sensitive');
      else
        perform ingest_write('employee_sensitive', 'insert', v_emp, p->'sensitive');
      end if;
    end if;

    for r in select * from jsonb_array_elements(coalesce(p->'provenance', '[]'::jsonb)) loop
      insert into field_provenance (org_id, employee_id, field_name, source, source_ref, confidence, verified_at)
      values (v_org, v_emp, r->>'field_name', (r->>'source')::source_type, r->'source_ref',
              (r->>'confidence')::confidence, now())
      on conflict (employee_id, field_name) do update
        set source = excluded.source, source_ref = excluded.source_ref,
            confidence = excluded.confidence, verified_at = excluded.verified_at;
    end loop;

    v_after := ingest_employee_snapshot(v_emp) || jsonb_build_object('row_ids', v_row_ids);
    insert into merge_log (org_id, employee_id, row_id, action, before, after, actor_id)
    values (v_org, v_emp, nullif(p->>'merge_row_id','')::uuid,
            case v_kind when 'create' then 'create' when 'auto_link' then 'auto_link' else 'link' end,
            v_before, v_after, v_actor);
  end if;

  for r in select * from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
    update import_rows set status = (r->>'status')::row_status,
      matched_employee_id = nullif(r->>'matched_employee_id','')::uuid,
      match_score = nullif(r->>'match_score','')::numeric
    where org_id = v_org and id = (r->>'id')::uuid;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'review', '[]'::jsonb)) loop
    insert into review_items (org_id, batch_id, row_id, candidate_employee_id, score, conflicts, status)
    values (v_org, (p->>'batch_id')::uuid, (r->>'row_id')::uuid, nullif(r->>'candidate_employee_id','')::uuid,
            nullif(r->>'score','')::numeric, coalesce(r->'conflicts','[]'::jsonb), 'open');
  end loop;

  if p ? 'resolve_item_id' then
    update review_items set status = 'resolved', resolution = p->>'resolution',
      resolved_by = v_actor, resolved_at = now()
    where org_id = v_org and id = (p->>'resolve_item_id')::uuid and status = 'open';
    if not found then raise exception 'Review item is not open' using errcode = '55000'; end if;
  end if;

  perform append_audit_self(
    case when v_emp is null then 'import_batch' else 'employee' end,
    coalesce(v_emp, (p->>'batch_id')::uuid),
    'ingest_' || v_kind,
    null,
    jsonb_build_object('batch_id', p->>'batch_id', 'row_ids', v_row_ids,
                       'resolution', p->>'resolution', 'review_item_id', p->>'resolve_item_id'));
  return v_emp;
end;
$$;

create or replace function public.undo_merge(p_merge uuid, p_conflicts jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_org uuid := require_ingest_role();
  m merge_log;
  v_current jsonb;
  v_sensitive jsonb;
  v_first_row uuid;
  v_batch uuid;
  v_score numeric;
begin
  -- Lets ingest_employee_snapshot() answer inside this transaction only (0019).
  perform set_config('hrtrust.internal_snapshot', 'on', true);
  select * into m from merge_log where org_id = v_org and id = p_merge for update;
  if not found then raise exception 'Merge not found' using errcode = 'P0002'; end if;
  if m.action not in ('auto_link','link') or m.before is null then
    raise exception 'Only merges into an existing employee can be undone' using errcode = '55000';
  end if;
  if exists(select 1 from merge_log where org_id = v_org and employee_id = m.employee_id and id <> m.id
            and created_at >= m.created_at) then
    raise exception 'A newer change to this employee must be undone first' using errcode = '55000';
  end if;

  v_current := ingest_employee_snapshot(m.employee_id);
  perform ingest_write('employees', 'update', m.employee_id, (m.before->'employee') - 'id' - 'org_id');

  v_sensitive := m.before->'sensitive';
  if v_sensitive is null or jsonb_typeof(v_sensitive) = 'null' then
    if exists(select 1 from employee_sensitive where org_id = v_org and employee_id = m.employee_id) then
      perform ingest_write('employee_sensitive', 'update', m.employee_id, jsonb_build_object(
        'pan_enc', null, 'pan_last4', null, 'pan_hash', null, 'aadhaar_enc', null, 'aadhaar_last4', null,
        'bank_account_enc', null, 'bank_account_last4', null, 'bank_account_hash', null, 'ifsc', null));
    end if;
  else
    perform ingest_write('employee_sensitive', 'update', m.employee_id, v_sensitive - 'employee_id' - 'org_id');
  end if;

  delete from field_provenance where org_id = v_org and employee_id = m.employee_id;
  insert into field_provenance (id, org_id, employee_id, field_name, source, source_ref, confidence, verified_at, updated_at)
  select x.id, x.org_id, x.employee_id, x.field_name, x.source, x.source_ref, x.confidence, x.verified_at, x.updated_at
  from jsonb_populate_recordset(null::field_provenance, coalesce(m.before->'provenance', '[]'::jsonb)) x;

  insert into merge_log (org_id, employee_id, row_id, action, before, after, actor_id)
  values (v_org, m.employee_id, m.row_id, 'undo', v_current,
          ingest_employee_snapshot(m.employee_id) || jsonb_build_object('undone_merge_id', m.id),
          auth_employee_id());

  update import_rows set status = 'in_review', matched_employee_id = null
  where org_id = v_org and id in (select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(m.after->'row_ids','[]'::jsonb)));

  v_first_row := coalesce(m.row_id, (select (m.after->'row_ids'->>0)::uuid));
  if v_first_row is not null then
    select batch_id, match_score into v_batch, v_score from import_rows where org_id = v_org and id = v_first_row;
    insert into review_items (org_id, batch_id, row_id, candidate_employee_id, score, conflicts, status)
    values (v_org, v_batch, v_first_row, m.employee_id, v_score, coalesce(p_conflicts, '[]'::jsonb), 'open');
    update import_batches set status = 'review' where org_id = v_org and id = v_batch;
  end if;

  perform append_audit_self('employee', m.employee_id, 'merge_undo', null,
    jsonb_build_object('merge_id', m.id, 'row_ids', m.after->'row_ids'));
  return m.employee_id;
end;
$$;
grant execute on function public.ingest_employee_snapshot(uuid) to authenticated;
revoke all on function public.ingest_candidates(text[], text[], text[], text[], text[], date[]) from public, anon, authenticated;
revoke all on function public.ingest_row_payload(uuid[]) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'ingest_operator(uuid)', 'ingest_employee_snapshot_for(uuid, uuid)',
    'ingest_candidates_for(uuid, text[], text[], text[], text[], text[], date[])',
    'ingest_row_payload_for(uuid, uuid[])'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke all on function public.ingest_employee_ids_by_email(text[]) from public, anon;
grant execute on function public.ingest_employee_ids_by_email(text[]) to authenticated;
