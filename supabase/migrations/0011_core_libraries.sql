revoke select on public.import_rows from authenticated;
grant select (id,org_id,batch_id,file_id,row_number,matched_employee_id,match_score,status,created_at)
on public.import_rows to authenticated;

create function public.health_ping() returns boolean language sql stable security invoker
set search_path='' as $$ select true $$;
grant execute on function public.health_ping() to anon, authenticated;

-- Keep canonical JSON and timestamp precision inside PostgreSQL.
create function public.first_broken_log(p_org uuid,p_table text) returns bigint
language plpgsql stable security invoker set search_path='' set timezone='UTC' as $$
declare broken bigint;
begin
  if p_table not in ('audit_log','access_log') then raise exception 'Invalid log'; end if;
  execute format('select id from (
    select id, prev_hash, hash, lag(hash,1,''GENESIS'') over(order by id) as expected_prev,
      encode(extensions.digest(prev_hash || (to_jsonb(entry)-''id''-''hash''-''prev_hash'')::text,''sha256''),''hex'') expected_hash
    from public.%I entry where org_id=$1
  ) checks where hash<>expected_hash or prev_hash<>expected_prev order by id limit 1',p_table)
  into broken using p_org;
  return broken;
end;
$$;
revoke all on function public.first_broken_log(uuid,text) from public,anon,authenticated;
grant execute on function public.first_broken_log(uuid,text) to service_role;

-- Called only by the audit module with a user ID verified by Supabase Auth.
create function public.audited_ciphertext(p_user uuid,p_actor uuid,p_org uuid,p_employee uuid,p_field text,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare actor profiles; subject uuid; ciphertext text;
begin
  select * into actor from profiles where id=p_user for share;
  if actor.org_id is null then return '{"status":"denied"}'; end if;
  select id into subject from employees where id=p_employee and org_id=actor.org_id;
  if actor.disabled or actor.employee_id is null or actor.employee_id is distinct from p_actor
     or actor.org_id is distinct from p_org or subject is null or actor.role not in ('hr','admin','payroll')
     or p_field not in ('pan','aadhaar','bank_account','gross','basic') or length(trim(p_reason))<10 then
    perform append_access(actor.org_id,actor.employee_id,subject,p_field,'denied',p_reason);
    return '{"status":"denied"}';
  end if;
  if p_field in ('gross','basic') then
    select case p_field when 'gross' then gross_enc else basic_enc end into ciphertext
      from salary_records where org_id=p_org and employee_id=subject and effective_from<=current_date
      order by effective_from desc,created_at desc,id desc limit 1;
  else
    select case p_field when 'pan' then pan_enc when 'aadhaar' then aadhaar_enc else bank_account_enc end into ciphertext
      from employee_sensitive where org_id=p_org and employee_id=subject;
  end if;
  perform append_access(actor.org_id,actor.employee_id,subject,p_field,'reveal',p_reason);
  return jsonb_build_object('status','allowed','cipher',ciphertext);
end;
$$;
revoke all on function public.audited_ciphertext(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.audited_ciphertext(uuid,uuid,uuid,uuid,text,text) to service_role;
