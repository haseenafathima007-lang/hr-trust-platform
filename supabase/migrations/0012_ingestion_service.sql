-- Phase 2 part B: database support for the ingestion service.
--
-- The app writes with the signed-in user's client, so RLS and column grants apply. Column grants
-- hide date_of_birth, ciphertext columns and import_rows.raw/normalized from `authenticated`, so the
-- few reads the ingestion service needs go through narrow security-definer functions that require
-- hr/admin and the caller's own organization. Every write path is security invoker.

-- Keyed hash of the PAN (HMAC-SHA256, FIELD_HASH_KEY) so imports can match on PAN without decrypting.
alter table public.employee_sensitive add column pan_hash text;
create index on public.employee_sensitive (org_id, pan_hash);
create index on public.employee_sensitive (org_id, bank_account_hash);
create index on public.employees (org_id, date_of_birth);

create function public.require_ingest_role() returns uuid
language plpgsql stable security invoker set search_path = public as $$
declare v_org uuid := auth_org_id();
begin
  if v_org is null or not has_role('hr','admin') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function public.require_ingest_role() from public, anon;
grant execute on function public.require_ingest_role() to authenticated;

-- Audit entry written as the signed-in HR/admin user, inside the caller's transaction.
create function public.append_audit_self(p_entity text, p_entity_id uuid, p_action text, p_before jsonb, p_after jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_org uuid := require_ingest_role();
begin
  return append_audit(v_org, auth_employee_id(), p_entity, p_entity_id, p_action, p_before, p_after);
end;
$$;
revoke all on function public.append_audit_self(text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.append_audit_self(text, uuid, text, jsonb, jsonb) to authenticated;

-- Full employee state (sensitive values as ciphertext, last4 and keyed hashes only) for merge_log snapshots.
create function public.ingest_employee_snapshot(p_employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_ingest_role(); result jsonb;
begin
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
revoke all on function public.ingest_employee_snapshot(uuid) from public, anon;
grant execute on function public.ingest_employee_snapshot(uuid) to authenticated;

-- Match candidates by blocking keys. Never returns the whole table, never returns plaintext identifiers.
create function public.ingest_candidates(
  p_emails text[], p_phones text[], p_codes text[], p_pan_hashes text[], p_bank_hashes text[], p_dobs date[])
returns table(id uuid, employee_code text, full_name text, email text, phone text, date_of_birth date,
              pan_hash text, bank_account_hash text)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_ingest_role();
begin
  return query
  select e.id, e.employee_code, e.full_name, e.email, e.phone, e.date_of_birth, s.pan_hash, s.bank_account_hash
  from employees e
  left join employee_sensitive s on s.org_id = e.org_id and s.employee_id = e.id
  where e.org_id = v_org and (
    e.email = any(p_emails) or e.phone = any(p_phones) or e.employee_code = any(p_codes)
    or s.pan_hash = any(p_pan_hashes) or s.bank_account_hash = any(p_bank_hashes)
    or e.date_of_birth = any(p_dobs))
  limit 5000;
end;
$$;
revoke all on function public.ingest_candidates(text[], text[], text[], text[], text[], date[]) from public, anon;
grant execute on function public.ingest_candidates(text[], text[], text[], text[], text[], date[]) to authenticated;

-- Normalized payload of import rows (sensitive values stay encrypted) for review resolution and undo.
create function public.ingest_row_payload(p_rows uuid[])
returns table(id uuid, batch_id uuid, file_id uuid, row_number integer, normalized jsonb, cluster_key text, status row_status)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_ingest_role();
begin
  return query
  select r.id, r.batch_id, r.file_id, r.row_number, r.normalized, r.cluster_key, r.status
  from import_rows r where r.org_id = v_org and r.id = any(p_rows);
end;
$$;
revoke all on function public.ingest_row_payload(uuid[]) from public, anon;
grant execute on function public.ingest_row_payload(uuid[]) to authenticated;

-- Writes only the listed columns. Uses jsonb_populate_record so no existing (ungranted) column is read.
create function public.ingest_write(p_table text, p_mode text, p_id uuid, p_values jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_org uuid := require_ingest_role();
  allowed text[];
  key_col text;
  cols text;
begin
  if p_table = 'employees' then
    key_col := 'id';
    allowed := array['employee_code','full_name','email','phone','date_of_birth','gender','department_id',
      'designation','location','manager_id','date_of_joining','date_of_exit','status','address',
      'emergency_contact_name','emergency_contact_phone'];
  elsif p_table = 'employee_sensitive' then
    key_col := 'employee_id';
    allowed := array['pan_enc','pan_last4','pan_hash','aadhaar_enc','aadhaar_last4','bank_account_enc',
      'bank_account_last4','bank_account_hash','ifsc'];
  else
    raise exception 'Unsupported table' using errcode = '22023';
  end if;
  select string_agg(quote_ident(k), ',') into cols
  from jsonb_object_keys(coalesce(p_values, '{}'::jsonb)) k where k = any(allowed);

  if p_mode = 'insert' then
    execute format('insert into public.%I (org_id, %I%s) select $3, $2%s from jsonb_populate_record(null::public.%I, $1)',
      p_table, key_col, coalesce(',' || cols, ''), coalesce(',' || cols, ''), p_table)
      using p_values, p_id, v_org;
  elsif p_mode = 'update' then
    if cols is null then return; end if;
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where org_id = $3 and %I = $2',
      p_table, cols, cols, p_table, key_col)
      using p_values, p_id, v_org;
  else
    raise exception 'Unsupported mode' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.ingest_write(text, text, uuid, jsonb) from public, anon;
grant execute on function public.ingest_write(text, text, uuid, jsonb) to authenticated;

/*
 Applies one cluster (or one review decision) atomically. Payload:
 { kind: create|auto_link|link|review|discard, batch_id, employee_id, employee: {...}, sensitive: {...},
   provenance: [{field_name, source, source_ref, confidence}], rows: [{id, status, matched_employee_id, match_score}],
   merge_row_id, review: [{row_id, candidate_employee_id, score, conflicts}], resolve_item_id, resolution }
*/
create function public.ingest_apply(p jsonb) returns uuid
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
revoke all on function public.ingest_apply(jsonb) from public, anon;
grant execute on function public.ingest_apply(jsonb) to authenticated;

-- Restores the employee to the merge's 'before' snapshot and reopens the incoming rows for review.
create function public.undo_merge(p_merge uuid, p_conflicts jsonb) returns uuid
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
revoke all on function public.undo_merge(uuid, jsonb) from public, anon;
grant execute on function public.undo_merge(uuid, jsonb) to authenticated;
