create table public.salary_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  effective_from date not null,
  gross_enc text not null,
  basic_enc text,
  approved_by uuid,
  approval_ref text,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,approved_by) references public.employees(org_id,id)
);

alter table public.salary_records enable row level security;
revoke all on public.salary_records from public, anon, authenticated;

create index on public.salary_records (org_id);

create index on public.salary_records (org_id,employee_id);

create index on public.salary_records (org_id,approved_by);

create policy salary_records_select_visible on public.salary_records
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant select (id,org_id,employee_id,effective_from,approved_by,approval_ref,created_at) on public.salary_records to authenticated;

create policy salary_records_insert_hr_admin on public.salary_records
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.salary_records to authenticated;

create policy salary_records_update_hr_admin on public.salary_records
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.salary_records to authenticated;

create policy salary_records_delete_hr_admin on public.salary_records
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.salary_records to authenticated;

create table public.payroll_checks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  period date not null check(extract(day from period)=1),
  status text not null check(status in ('running','done')),
  stats jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,created_by) references public.employees(org_id,id)
);

alter table public.payroll_checks enable row level security;
revoke all on public.payroll_checks from public, anon, authenticated;

create index on public.payroll_checks (org_id);

create index on public.payroll_checks (org_id,created_by);

create table public.payroll_flags (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  check_id uuid not null,
  employee_id uuid not null,
  code text not null,
  severity flag_severity not null,
  message text,
  fix_url text,
  resolved boolean not null default false,
  override_reason text,
  overridden_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,check_id) references public.payroll_checks(org_id,id),
  foreign key (org_id,overridden_by) references public.employees(org_id,id),
  check ((overridden_by is null and override_reason is null) or (overridden_by is not null and nullif(btrim(override_reason),'') is not null))
);

alter table public.payroll_flags enable row level security;
revoke all on public.payroll_flags from public, anon, authenticated;

create index on public.payroll_flags (org_id);

create index on public.payroll_flags (org_id,employee_id);

create index on public.payroll_flags (org_id,check_id);

create index on public.payroll_flags (org_id,overridden_by);

create table public.payroll_exports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  check_id uuid not null,
  format text not null check(format in ('generic','tally')),
  row_count integer check(row_count >= 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,check_id) references public.payroll_checks(org_id,id),
  foreign key (org_id,created_by) references public.employees(org_id,id)
);

alter table public.payroll_exports enable row level security;
revoke all on public.payroll_exports from public, anon, authenticated;

create index on public.payroll_exports (org_id);

create index on public.payroll_exports (org_id,check_id);

create index on public.payroll_exports (org_id,created_by);

create policy payroll_checks_select_visible on public.payroll_checks
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant select on public.payroll_checks to authenticated;

create policy payroll_flags_select_visible on public.payroll_flags
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant select on public.payroll_flags to authenticated;

create policy payroll_exports_select_visible on public.payroll_exports
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant select on public.payroll_exports to authenticated;

create policy payroll_flags_insert_hr_admin on public.payroll_flags
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.payroll_flags to authenticated;

create policy payroll_flags_update_hr_admin on public.payroll_flags
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.payroll_flags to authenticated;

create policy payroll_flags_insert_payroll on public.payroll_flags
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('payroll') and not resolved and overridden_by is null));
grant insert on public.payroll_flags to authenticated;

create policy payroll_checks_insert_operators on public.payroll_checks
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant insert on public.payroll_checks to authenticated;

create policy payroll_checks_update_operators on public.payroll_checks
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin','payroll')))
with check (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant update on public.payroll_checks to authenticated;

create policy payroll_exports_insert_operators on public.payroll_exports
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin','payroll')));
grant insert on public.payroll_exports to authenticated;
