create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  code text not null check(code in ('CL','SL','EL','LOP')),
  name text not null,
  annual_quota numeric,
  unique (org_id, id),
  unique(org_id,code)
);

alter table public.leave_types enable row level security;
revoke all on public.leave_types from public, anon, authenticated;

create index on public.leave_types (org_id);

create table public.policy_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  name text not null,
  priority integer not null,
  rule jsonb not null,
  active boolean default true,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);

alter table public.policy_rules enable row level security;
revoke all on public.policy_rules from public, anon, authenticated;

create index on public.policy_rules (org_id);

create table public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  leave_type_id uuid not null,
  year int not null,
  balance numeric not null,
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,leave_type_id) references public.leave_types(org_id,id),
  unique(employee_id,leave_type_id,year)
);

alter table public.leave_balances enable row level security;
revoke all on public.leave_balances from public, anon, authenticated;

create index on public.leave_balances (org_id);

create index on public.leave_balances (org_id,employee_id);

create index on public.leave_balances (org_id,leave_type_id);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  leave_type_id uuid not null,
  start_date date not null,
  end_date date not null check(end_date >= start_date),
  days numeric not null check(days >= 0),
  reason text,
  status leave_status not null default 'submitted',
  current_approver_id uuid,
  escalation_level int default 0,
  sla_due_at timestamptz,
  reminder_sent_at timestamptz,
  auto_rule_id uuid,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,leave_type_id) references public.leave_types(org_id,id),
  foreign key (org_id,current_approver_id) references public.employees(org_id,id),
  foreign key (org_id,auto_rule_id) references public.policy_rules(org_id,id),
  foreign key (org_id,decided_by) references public.employees(org_id,id),
  check(status <> 'rejected' or nullif(btrim(decision_note),'') is not null)
);

alter table public.leave_requests enable row level security;
revoke all on public.leave_requests from public, anon, authenticated;

create index on public.leave_requests (org_id);

create trigger touch_updated_at before update on public.leave_requests
for each row execute function public.touch_updated_at();

create index on public.leave_requests (org_id,employee_id);

create index on public.leave_requests (org_id,leave_type_id);

create index on public.leave_requests (org_id,current_approver_id);

create index on public.leave_requests (org_id,auto_rule_id);

create index on public.leave_requests (org_id,decided_by);

create table public.action_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  purpose text not null check(purpose in ('approve','reject','nudge')),
  subject_id uuid not null,
  recipient_employee_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,recipient_employee_id) references public.employees(org_id,id)
);

alter table public.action_tokens enable row level security;
revoke all on public.action_tokens from public, anon, authenticated;

create index on public.action_tokens (org_id);

create index on public.action_tokens (org_id,recipient_employee_id);

create table public.delegations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  approver_id uuid not null,
  delegate_id uuid not null,
  start_date date not null,
  end_date date not null check(end_date >= start_date),
  unique (org_id, id),
  foreign key (org_id,approver_id) references public.employees(org_id,id),
  foreign key (org_id,delegate_id) references public.employees(org_id,id)
);

alter table public.delegations enable row level security;
revoke all on public.delegations from public, anon, authenticated;

create index on public.delegations (org_id);

create index on public.delegations (org_id,approver_id);

create index on public.delegations (org_id,delegate_id);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  date date not null,
  status attendance_status not null,
  source source_type,
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  unique(employee_id,date)
);

alter table public.attendance enable row level security;
revoke all on public.attendance from public, anon, authenticated;

create index on public.attendance (org_id);

create index on public.attendance (org_id,employee_id);

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  date date not null,
  name text not null,
  unique (org_id, id),
  unique(org_id,date)
);

alter table public.holidays enable row level security;
revoke all on public.holidays from public, anon, authenticated;

create index on public.holidays (org_id);

create policy leave_types_select_visible on public.leave_types
for select to authenticated
using (org_id = auth_org_id());
grant select on public.leave_types to authenticated;

create policy leave_types_insert_hr_admin on public.leave_types
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.leave_types to authenticated;

create policy leave_types_update_hr_admin on public.leave_types
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.leave_types to authenticated;

create policy leave_types_delete_hr_admin on public.leave_types
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.leave_types to authenticated;

create policy holidays_select_visible on public.holidays
for select to authenticated
using (org_id = auth_org_id());
grant select on public.holidays to authenticated;

create policy holidays_insert_hr_admin on public.holidays
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.holidays to authenticated;

create policy holidays_update_hr_admin on public.holidays
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.holidays to authenticated;

create policy holidays_delete_hr_admin on public.holidays
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.holidays to authenticated;

create policy policy_rules_select_visible on public.policy_rules
for select to authenticated
using (org_id = auth_org_id());
grant select on public.policy_rules to authenticated;

create policy policy_rules_insert_hr_admin on public.policy_rules
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.policy_rules to authenticated;

create policy policy_rules_update_hr_admin on public.policy_rules
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.policy_rules to authenticated;

create policy policy_rules_delete_hr_admin on public.policy_rules
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.policy_rules to authenticated;

create policy leave_balances_select_visible on public.leave_balances
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or (has_role('manager') and is_manager_of(employee_id)) or has_role('hr','admin','payroll')));
grant select on public.leave_balances to authenticated;

create policy leave_balances_insert_hr_admin on public.leave_balances
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.leave_balances to authenticated;

create policy leave_balances_update_hr_admin on public.leave_balances
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.leave_balances to authenticated;

create policy leave_balances_delete_hr_admin on public.leave_balances
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.leave_balances to authenticated;

create policy leave_requests_select_visible on public.leave_requests
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or (has_role('manager') and is_manager_of(employee_id)) or has_role('hr','admin','payroll')));
grant select on public.leave_requests to authenticated;

create policy leave_requests_insert_hr_admin on public.leave_requests
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.leave_requests to authenticated;

create policy leave_requests_update_hr_admin on public.leave_requests
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.leave_requests to authenticated;

create policy leave_requests_delete_hr_admin on public.leave_requests
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.leave_requests to authenticated;

create policy attendance_select_visible on public.attendance
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or (has_role('manager') and is_manager_of(employee_id)) or has_role('hr','admin','payroll')));
grant select on public.attendance to authenticated;

create policy attendance_insert_hr_admin on public.attendance
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.attendance to authenticated;

create policy attendance_update_hr_admin on public.attendance
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.attendance to authenticated;

create policy attendance_delete_hr_admin on public.attendance
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.attendance to authenticated;

create policy delegations_select_visible on public.delegations
for select to authenticated
using (org_id = auth_org_id() and (auth_employee_id() in (approver_id,delegate_id) or has_role('hr','admin')));
grant select on public.delegations to authenticated;

create policy delegations_insert_hr_admin on public.delegations
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.delegations to authenticated;

create policy delegations_update_hr_admin on public.delegations
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.delegations to authenticated;

create policy delegations_delete_hr_admin on public.delegations
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.delegations to authenticated;

create policy leave_requests_insert_self on public.leave_requests
for insert to authenticated
with check (org_id = auth_org_id() and (employee_id = auth_employee_id() and status = 'submitted' and decided_by is null and decided_at is null and auto_rule_id is null and current_approver_id is null and escalation_level = 0));
grant insert on public.leave_requests to authenticated;
