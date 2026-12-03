-- Phase 5: pre-payroll input checks and exports (PAY-1..PAY-5). We validate and export payroll
-- inputs; nothing here computes PF, ESI, PT, TDS or net pay (ADR-004).
--
-- Column grants hide bank hashes, PAN presence and salary ciphertext from `authenticated`, so the
-- check and export read through narrow security-definer functions restricted to hr/admin/payroll.
-- A completed check is signed by the server (HMAC, src/lib/crypto/payroll.ts) and export verifies
-- the signature, so a check row written directly through the API cannot unlock an export.

alter table public.payroll_checks add column signature text;
-- Groups flags that are one problem (e.g. both people sharing a bank account) for the issue count.
alter table public.payroll_flags add column issue_key text;
create index on public.payroll_flags (org_id, check_id, severity, resolved);
create index on public.salary_records (org_id, employee_id, effective_from);
create index on public.attendance (org_id, date);

create function public.require_payroll_role() returns uuid
language plpgsql stable security invoker set search_path = public as $$
declare v_org uuid := auth_org_id();
begin
  if v_org is null or not has_role('hr','admin','payroll') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- Audit entry written as the signed-in hr/admin/payroll user, inside the caller's transaction.
create function public.payroll_audit(p_entity text, p_entity_id uuid, p_action text, p_after jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_org uuid := require_payroll_role();
begin
  return append_audit(v_org, auth_employee_id(), p_entity, p_entity_id, p_action, null, p_after);
end;
$$;

-- Employees active on any day of the period, with the facts the checks need. Identifiers appear
-- only as presence flags and the keyed bank hash; no plaintext or ciphertext.
create function public.payroll_check_inputs(p_period date)
returns table(employee_id uuid, full_name text, employee_code text, department text, status employee_status,
              date_of_joining date, date_of_exit date, has_bank boolean, has_ifsc boolean, has_pan boolean,
              bank_account_hash text, bank_verified_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := require_payroll_role(); v_end date := (p_period + interval '1 month - 1 day')::date;
begin
  if extract(day from p_period) <> 1 then raise exception 'Period must be the first day of a month' using errcode = '22023'; end if;
  return query
  select e.id, e.full_name, e.employee_code, d.name, e.status, e.date_of_joining, e.date_of_exit,
         s.bank_account_enc is not null, s.ifsc is not null, s.pan_enc is not null, s.bank_account_hash, p.verified_at
  from employees e
  left join departments d on d.id = e.department_id
  left join employee_sensitive s on s.org_id = e.org_id and s.employee_id = e.id
  left join field_provenance p on p.org_id = e.org_id and p.employee_id = e.id and p.field_name = 'bank_account'
  where e.org_id = v_org
    and (e.date_of_joining is null or e.date_of_joining <= v_end)
    and (e.date_of_exit is null or e.date_of_exit >= p_period)
    and (e.status = 'active' or e.date_of_exit >= p_period)
  order by e.full_name;
end;
$$;

-- The signed-in user behind a service-role call, verified by Supabase Auth on the server (same
-- pattern as audited_ciphertext in 0011). Ciphertext-returning functions are service-role only, so
-- ciphertext never reaches a browser.
create function public.payroll_operator(p_user uuid) returns profiles
language plpgsql stable security definer set search_path = public as $$
declare a profiles;
begin
  select * into a from profiles where id = p_user;
  if not found or a.disabled or a.employee_id is null or a.role not in ('hr','admin','payroll') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return a;
end;
$$;

-- Salary history up to the end of the period, as ciphertext, for PAY_OUTLIER (decrypted on the
-- server in src/lib/crypto). A system check: one access_log row for the run, not one per employee.
create function public.payroll_salary_history(p_user uuid, p_period date)
returns table(employee_id uuid, effective_from date, approved_by uuid, gross_enc text)
language plpgsql security definer set search_path = public as $$
declare a profiles := payroll_operator(p_user); v_end date := (p_period + interval '1 month - 1 day')::date;
begin
  perform append_access(a.org_id, a.employee_id, null, 'gross', 'view',
    'Pre-payroll outlier check ' || to_char(p_period, 'YYYY-MM'));
  return query
  select r.employee_id, r.effective_from, r.approved_by, r.gross_enc
  from salary_records r where r.org_id = a.org_id and r.effective_from <= v_end
  order by r.employee_id, r.effective_from, r.created_at;
end;
$$;

-- PAY-4: HR/admin overrides one flag with a written reason. Direct updates are revoked below.
create function public.override_payroll_flag(p_flag uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := auth_org_id(); f payroll_flags;
begin
  if v_org is null or not has_role('hr','admin') then raise exception 'Only HR can override payroll flags' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 15 then
    raise exception 'Give a reason of at least 15 characters' using errcode = '22023';
  end if;
  select * into f from payroll_flags where org_id = v_org and id = p_flag for update;
  if not found then raise exception 'Flag not found' using errcode = 'P0002'; end if;
  if f.resolved then raise exception 'This flag is already resolved' using errcode = '55000'; end if;
  update payroll_flags set resolved = true, override_reason = btrim(p_reason), overridden_by = auth_employee_id() where id = f.id;
  perform append_audit(v_org, auth_employee_id(), 'payroll_flag', f.id, 'payroll_flag_overridden', null,
    jsonb_build_object('check_id', f.check_id, 'code', f.code, 'employee_id', f.employee_id, 'reason', btrim(p_reason)));
end;
$$;

-- PAY-5: export rows for a done, unblocked check. One access_log 'export' row per employee and the
-- payroll_exports row are written in the same transaction as the read. Service role only.
create function public.payroll_export_rows(p_user uuid, p_check uuid, p_format text)
returns table(employee_id uuid, employee_code text, full_name text, department text, date_of_joining date,
              date_of_exit date, bank_account_enc text, pan_enc text, ifsc text, gross_enc text)
language plpgsql security definer set search_path = public as $$
declare a profiles := payroll_operator(p_user); c payroll_checks; v_blockers int; v_end date; v_reason text; r record; v_count int := 0;
begin
  if p_format not in ('generic','tally') then raise exception 'Unsupported format' using errcode = '22023'; end if;
  select * into c from payroll_checks pc where pc.org_id = a.org_id and pc.id = p_check;
  if not found then raise exception 'Check not found' using errcode = 'P0002'; end if;
  if c.status <> 'done' then raise exception 'This check has not finished' using errcode = '55000'; end if;
  select count(*) into v_blockers from payroll_flags f where f.check_id = c.id and f.severity = 'critical' and not f.resolved;
  if v_blockers > 0 then
    raise exception '% critical issue(s) block export', v_blockers using errcode = '55000';
  end if;
  v_end := (c.period + interval '1 month - 1 day')::date;
  v_reason := 'Payroll export ' || to_char(c.period, 'YYYY-MM') || ' ' || p_format;
  for r in
    select e.id, e.employee_code as code, e.full_name as name, d.name as dept, e.date_of_joining as joined, e.date_of_exit as exited,
           s.bank_account_enc as bank, s.pan_enc as pan, s.ifsc as ifsc_code,
           (select sr.gross_enc from salary_records sr where sr.org_id = a.org_id and sr.employee_id = e.id and sr.effective_from <= v_end
             order by sr.effective_from desc, sr.created_at desc limit 1) as gross
    from employees e
    left join departments d on d.id = e.department_id
    left join employee_sensitive s on s.org_id = e.org_id and s.employee_id = e.id
    where e.org_id = a.org_id
      and (e.date_of_joining is null or e.date_of_joining <= v_end)
      and (e.date_of_exit is null or e.date_of_exit >= c.period)
      and (e.status = 'active' or e.date_of_exit >= c.period)
    order by e.employee_code nulls last, e.full_name
  loop
    perform append_access(a.org_id, a.employee_id, r.id, 'bank_account,pan,gross', 'export', v_reason);
    v_count := v_count + 1;
    employee_id := r.id; employee_code := r.code; full_name := r.name; department := r.dept;
    date_of_joining := r.joined; date_of_exit := r.exited; bank_account_enc := r.bank;
    pan_enc := r.pan; ifsc := r.ifsc_code; gross_enc := r.gross;
    return next;
  end loop;
  insert into payroll_exports (org_id, check_id, format, row_count, created_by)
  values (a.org_id, c.id, p_format, v_count, a.employee_id);
  perform append_audit(a.org_id, a.employee_id, 'payroll_check', c.id, 'payroll_exported', null,
    jsonb_build_object('format', p_format, 'rows', v_count, 'period', to_char(c.period, 'YYYY-MM')));
end;
$$;

-- Flags change only through override_payroll_flag (no silent resolve without a reason).
drop policy payroll_flags_update_hr_admin on public.payroll_flags;
revoke update on public.payroll_flags from authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'require_payroll_role()', 'payroll_audit(text, uuid, text, jsonb)', 'payroll_check_inputs(date)',
    'override_payroll_flag(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'payroll_operator(uuid)', 'payroll_salary_history(uuid, date)', 'payroll_export_rows(uuid, uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
