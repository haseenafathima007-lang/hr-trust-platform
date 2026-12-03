create table public.departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id,name)
);

alter table public.departments enable row level security;
revoke all on public.departments from public, anon, authenticated;

create index on public.departments (org_id);

create policy departments_select_visible on public.departments
for select to authenticated
using (org_id = auth_org_id());
grant select on public.departments to authenticated;

create policy departments_insert_hr_admin on public.departments
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.departments to authenticated;

create policy departments_update_hr_admin on public.departments
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.departments to authenticated;

create policy departments_delete_hr_admin on public.departments
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.departments to authenticated;

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_code text,
  full_name text not null,
  email text check (email = lower(email)),
  phone text check (phone ~ '^\+[1-9][0-9]{1,14}$'),
  date_of_birth date,
  gender text,
  department_id uuid,
  designation text,
  location text,
  manager_id uuid,
  date_of_joining date,
  date_of_exit date,
  status employee_status not null default 'active',
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id,employee_code),
  foreign key (org_id,manager_id) references public.employees(org_id,id),
  foreign key (org_id,department_id) references public.departments(org_id,id)
);

alter table public.employees enable row level security;
revoke all on public.employees from public, anon, authenticated;

create index on public.employees (org_id);

create trigger touch_updated_at before update on public.employees
for each row execute function public.touch_updated_at();

alter table public.profiles add foreign key (org_id,employee_id) references public.employees(org_id,id);

create function public.is_manager_of(target uuid) returns boolean language sql stable security definer set search_path = public as $$
 select exists(select 1 from public.employees where org_id = auth_org_id() and id = target and manager_id = auth_employee_id());
$$;

revoke all on function is_manager_of(uuid) from public, anon;
grant execute on function is_manager_of(uuid) to authenticated;

create policy employees_select_visible on public.employees
for select to authenticated
using (org_id = auth_org_id() and (id = auth_employee_id() or has_role('hr','admin','payroll') or (has_role('manager') and is_manager_of(id))));
grant select (id,org_id,employee_code,full_name,email,phone,department_id,designation,location,manager_id,date_of_joining,date_of_exit,status,created_at,updated_at) on public.employees to authenticated;

create policy employees_insert_hr_admin on public.employees
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.employees to authenticated;

create policy employees_update_hr_admin on public.employees
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.employees to authenticated;

create function public.employee_private_details(target uuid)
returns table(date_of_birth date, gender text, address text, emergency_contact_name text, emergency_contact_phone text)
language sql stable security definer set search_path = public as $$
 select e.date_of_birth,e.gender,e.address,e.emergency_contact_name,e.emergency_contact_phone
 from public.employees e where e.org_id = auth_org_id() and e.id = target
 and (has_role('hr','admin') or (has_role('employee','manager') and e.id = auth_employee_id()));
$$;

revoke all on function employee_private_details(uuid) from public, anon;
grant execute on function employee_private_details(uuid) to authenticated;

create table public.employee_sensitive (
  employee_id uuid primary key,
  org_id uuid not null references public.organizations(id),
  pan_enc text,
  pan_last4 text,
  aadhaar_enc text,
  aadhaar_last4 text,
  bank_account_enc text,
  bank_account_last4 text,
  bank_account_hash text,
  ifsc text,
  updated_at timestamptz not null default now(),
  foreign key (org_id,employee_id) references public.employees(org_id,id)
);

alter table public.employee_sensitive enable row level security;
revoke all on public.employee_sensitive from public, anon, authenticated;

create index on public.employee_sensitive (org_id);

create trigger touch_updated_at before update on public.employee_sensitive
for each row execute function public.touch_updated_at();

create index on public.employee_sensitive (org_id,employee_id);

create policy employee_sensitive_select_visible on public.employee_sensitive
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or has_role('hr','admin','payroll')));
grant select (org_id, employee_id, ifsc) on public.employee_sensitive to authenticated;

create policy employee_sensitive_insert_hr_admin on public.employee_sensitive
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.employee_sensitive to authenticated;

create policy employee_sensitive_update_hr_admin on public.employee_sensitive
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.employee_sensitive to authenticated;

create table public.field_provenance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  field_name text not null,
  source source_type not null,
  source_ref jsonb,
  confidence confidence,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  unique (employee_id,field_name)
);

alter table public.field_provenance enable row level security;
revoke all on public.field_provenance from public, anon, authenticated;

create index on public.field_provenance (org_id);

create trigger touch_updated_at before update on public.field_provenance
for each row execute function public.touch_updated_at();

create index on public.field_provenance (org_id,employee_id);

create policy field_provenance_select_visible on public.field_provenance
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or has_role('hr','admin')));
grant select on public.field_provenance to authenticated;

create policy field_provenance_insert_hr_admin on public.field_provenance
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.field_provenance to authenticated;

create policy field_provenance_update_hr_admin on public.field_provenance
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.field_provenance to authenticated;

create policy field_provenance_delete_hr_admin on public.field_provenance
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.field_provenance to authenticated;

create table public.change_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  field_name text not null,
  new_value_enc text,
  new_value_last4 text,
  status change_status not null default 'pending',
  requested_via source_type,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,decided_by) references public.employees(org_id,id)
);

alter table public.change_requests enable row level security;
revoke all on public.change_requests from public, anon, authenticated;

create index on public.change_requests (org_id);

create index on public.change_requests (org_id,employee_id);

create index on public.change_requests (org_id,decided_by);

create policy change_requests_select_visible on public.change_requests
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or has_role('hr','admin')));
grant select (id,org_id,employee_id,field_name,status,requested_via,decided_by,decided_at,created_at) on public.change_requests to authenticated;

create policy change_requests_insert_hr_admin on public.change_requests
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.change_requests to authenticated;

create policy change_requests_update_hr_admin on public.change_requests
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.change_requests to authenticated;

create index on public.employees (org_id,email);

create index on public.employees (org_id,phone);

create index on public.employees (org_id,manager_id);

create index on public.employees (org_id,department_id);
