create table public.audit_log (
  id bigserial primary key,
  org_id uuid not null references public.organizations(id),
  actor_id uuid,
  entity text,
  entity_id uuid,
  action text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  prev_hash text not null,
  hash text not null,
  unique (org_id, id),
  foreign key (org_id,actor_id) references public.employees(org_id,id)
);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from public, anon, authenticated;

create index on public.audit_log (org_id);

create index on public.audit_log (org_id,actor_id);

create index on public.audit_log(org_id,id desc);

create policy audit_log_select_visible on public.audit_log
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.audit_log to authenticated;

create function public.append_audit(p_org_id uuid, p_actor_id uuid, p_entity text, p_entity_id uuid, p_action text, p_before jsonb, p_after jsonb) returns bigint
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  entry public.audit_log;
begin
  perform pg_advisory_xact_lock(hashtext(p_org_id::text));
  select hash into entry.prev_hash from public.audit_log where org_id=p_org_id order by id desc limit 1;
  entry.prev_hash := coalesce(entry.prev_hash,'GENESIS');
  entry.created_at := clock_timestamp();
  entry.org_id := p_org_id;
  entry.actor_id := p_actor_id;
  entry.entity := p_entity;
  entry.entity_id := p_entity_id;
  entry.action := p_action;
  entry.before := p_before;
  entry.after := p_after;
  entry.hash := encode(extensions.digest(entry.prev_hash || jsonb_build_object(
    'org_id',entry.org_id, 'actor_id',entry.actor_id, 'entity',entry.entity, 'entity_id',entry.entity_id, 'action',entry.action, 'before',entry.before, 'after',entry.after, 'created_at',entry.created_at
  )::text,'sha256'),'hex');
  insert into public.audit_log (org_id, actor_id, entity, entity_id, action, before, after,created_at,prev_hash,hash)
  values (entry.org_id, entry.actor_id, entry.entity, entry.entity_id, entry.action, entry.before, entry.after,entry.created_at,entry.prev_hash,entry.hash)
  returning id into entry.id;
  return entry.id;
end;
$$;
revoke all on function public.append_audit(uuid, uuid, text, uuid, text, jsonb, jsonb) from public,anon,authenticated;
grant execute on function public.append_audit(uuid, uuid, text, uuid, text, jsonb, jsonb) to service_role;
revoke insert,update,delete,truncate on public.audit_log from service_role;

create table public.access_log (
  id bigserial primary key,
  org_id uuid not null references public.organizations(id),
  actor_id uuid,
  subject_employee_id uuid,
  field_name text,
  action access_action,
  reason text,
  created_at timestamptz not null default now(),
  prev_hash text not null,
  hash text not null,
  unique (org_id, id),
  foreign key (org_id,actor_id) references public.employees(org_id,id),
  foreign key (org_id,subject_employee_id) references public.employees(org_id,id)
);

alter table public.access_log enable row level security;
revoke all on public.access_log from public, anon, authenticated;

create index on public.access_log (org_id);

create index on public.access_log (org_id,actor_id);

create index on public.access_log (org_id,subject_employee_id);

create index on public.access_log(org_id,id desc);

create policy access_log_select_visible on public.access_log
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin') or subject_employee_id = auth_employee_id()));
grant select on public.access_log to authenticated;

create function public.append_access(p_org_id uuid, p_actor_id uuid, p_subject_employee_id uuid, p_field_name text, p_action access_action, p_reason text) returns bigint
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  entry public.access_log;
begin
  perform pg_advisory_xact_lock(hashtext(p_org_id::text));
  select hash into entry.prev_hash from public.access_log where org_id=p_org_id order by id desc limit 1;
  entry.prev_hash := coalesce(entry.prev_hash,'GENESIS');
  entry.created_at := clock_timestamp();
  entry.org_id := p_org_id;
  entry.actor_id := p_actor_id;
  entry.subject_employee_id := p_subject_employee_id;
  entry.field_name := p_field_name;
  entry.action := p_action;
  entry.reason := p_reason;
  entry.hash := encode(extensions.digest(entry.prev_hash || jsonb_build_object(
    'org_id',entry.org_id, 'actor_id',entry.actor_id, 'subject_employee_id',entry.subject_employee_id, 'field_name',entry.field_name, 'action',entry.action, 'reason',entry.reason, 'created_at',entry.created_at
  )::text,'sha256'),'hex');
  insert into public.access_log (org_id, actor_id, subject_employee_id, field_name, action, reason,created_at,prev_hash,hash)
  values (entry.org_id, entry.actor_id, entry.subject_employee_id, entry.field_name, entry.action, entry.reason,entry.created_at,entry.prev_hash,entry.hash)
  returning id into entry.id;
  return entry.id;
end;
$$;
revoke all on function public.append_access(uuid, uuid, uuid, text, access_action, text) from public,anon,authenticated;
grant execute on function public.append_access(uuid, uuid, uuid, text, access_action, text) to service_role;
revoke insert,update,delete,truncate on public.access_log from service_role;

create table public.offboarding (
  employee_id uuid primary key,
  org_id uuid not null references public.organizations(id),
  exit_date date not null,
  access_revoked_at timestamptz,
  anonymize_after date,
  anonymized_at timestamptz,
  foreign key (org_id,employee_id) references public.employees(org_id,id)
);

alter table public.offboarding enable row level security;
revoke all on public.offboarding from public, anon, authenticated;

create index on public.offboarding (org_id);

create index on public.offboarding (org_id,employee_id);

create policy offboarding_select_visible on public.offboarding
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.offboarding to authenticated;

create policy offboarding_insert_hr_admin on public.offboarding
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.offboarding to authenticated;

create policy offboarding_update_hr_admin on public.offboarding
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.offboarding to authenticated;

create policy offboarding_delete_hr_admin on public.offboarding
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.offboarding to authenticated;

create table public.report_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  actor_id uuid not null,
  question text,
  spec jsonb,
  allowed boolean not null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,actor_id) references public.employees(org_id,id)
);

alter table public.report_queries enable row level security;
revoke all on public.report_queries from public, anon, authenticated;

create index on public.report_queries (org_id);

create index on public.report_queries (org_id,actor_id);

create policy report_queries_select_visible on public.report_queries
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin') or actor_id = auth_employee_id()));
grant select on public.report_queries to authenticated;

create policy report_queries_insert_self on public.report_queries
for insert to authenticated
with check (org_id = auth_org_id() and (actor_id = auth_employee_id()));
grant insert on public.report_queries to authenticated;


-- Returning zero rows preserves the denial log (raising would roll it back).
create function public.masked_identifiers(target uuid)
returns table(pan_last4 text, aadhaar_last4 text, bank_account_last4 text)
language plpgsql security definer set search_path = public as $$
declare
  tenant uuid := auth_org_id();
  actor uuid := auth_employee_id();
  allowed boolean;
  field text;
begin
  if tenant is null then return; end if;
  allowed := exists(select from public.employees where org_id=tenant and id=target)
    and (actor=target or has_role('hr','admin','payroll'));
  foreach field in array array['pan','aadhaar','bank_account'] loop
    perform public.append_access(tenant,actor,
      (select id from public.employees where org_id=tenant and id=target),
      field,case when allowed then 'view'::access_action else 'denied'::access_action end,null);
  end loop;
  if allowed then
    return query select s.pan_last4,s.aadhaar_last4,s.bank_account_last4
    from public.employee_sensitive s where s.org_id=tenant and s.employee_id=target;
  end if;
end;
$$;
revoke all on function public.masked_identifiers(uuid) from public,anon;
grant execute on function public.masked_identifiers(uuid) to authenticated;
