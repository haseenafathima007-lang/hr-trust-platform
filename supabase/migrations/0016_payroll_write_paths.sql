-- Phase 5 verification follow-up: check summaries and export history are written only by the
-- server path, so a payroll user's browser session cannot make a check look clean or invent an
-- export. The export gate itself was already enforced by 0015 (signature + unresolved-flag count).
--
--   payroll_checks   insert: only a new 'running' check by the signed-in operator, unsigned, no stats.
--                    update: none. The server completes a check via payroll_complete_check()
--                    (service role, called from src/lib/audit after Supabase Auth verifies the user).
--   payroll_flags    insert: only unresolved flags into the operator's own 'running' check.
--   payroll_exports  insert: none. payroll_export_rows() (0015) writes the row in the export transaction.

drop policy payroll_checks_insert_operators on public.payroll_checks;
create policy payroll_checks_insert_operators on public.payroll_checks
for insert to authenticated
with check (org_id = auth_org_id() and has_role('hr','admin','payroll')
  and status = 'running' and created_by = auth_employee_id() and signature is null and stats is null);

drop policy payroll_checks_update_operators on public.payroll_checks;
revoke update on public.payroll_checks from authenticated;

drop policy payroll_flags_insert_hr_admin on public.payroll_flags;
drop policy payroll_flags_insert_payroll on public.payroll_flags;
create policy payroll_flags_insert_running_check on public.payroll_flags
for insert to authenticated
with check (org_id = auth_org_id() and has_role('hr','admin','payroll')
  and not resolved and override_reason is null and overridden_by is null
  and exists (select 1 from payroll_checks c
              where c.org_id = payroll_flags.org_id and c.id = payroll_flags.check_id
                and c.status = 'running' and c.created_by = auth_employee_id()));

drop policy payroll_exports_insert_operators on public.payroll_exports;
revoke insert on public.payroll_exports from authenticated;

-- Marks the operator's own running check done with the server-computed stats and signature, and
-- writes the audit entry in the same transaction. Service role only.
create function public.payroll_complete_check(p_user uuid, p_check uuid, p_stats jsonb, p_signature text)
returns void language plpgsql security definer set search_path = public as $$
declare a profiles := payroll_operator(p_user); c payroll_checks;
begin
  select * into c from payroll_checks where org_id = a.org_id and id = p_check for update;
  if not found then raise exception 'Check not found' using errcode = 'P0002'; end if;
  if c.status <> 'running' or c.created_by is distinct from a.employee_id then
    raise exception 'This check cannot be completed' using errcode = '55000';
  end if;
  if p_signature is null or p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    raise exception 'Stats and signature are required' using errcode = '22023';
  end if;
  update payroll_checks set status = 'done', stats = p_stats, signature = p_signature where id = c.id;
  perform append_audit(a.org_id, a.employee_id, 'payroll_check', c.id, 'payroll_check_run', null,
    jsonb_build_object('period', c.period, 'critical', p_stats->'critical', 'warning', p_stats->'warning',
                       'critical_issues', p_stats->'critical_issues'));
end;
$$;
revoke all on function public.payroll_complete_check(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.payroll_complete_check(uuid, uuid, jsonb, text) to service_role;

-- Replaced by payroll_complete_check(); nothing else wrote audit entries through it.
drop function public.payroll_audit(text, uuid, text, jsonb);
