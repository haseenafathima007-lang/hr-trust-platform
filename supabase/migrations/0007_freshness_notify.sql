create table public.nudges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  field_name text not null,
  channel notify_channel,
  token_id uuid,
  status text check(status in ('sent','confirmed','updated','expired')),
  sent_at timestamptz,
  responded_at timestamptz,
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,token_id) references public.action_tokens(org_id,id)
);

alter table public.nudges enable row level security;
revoke all on public.nudges from public, anon, authenticated;

create index on public.nudges (org_id);

create index on public.nudges (org_id,employee_id);

create index on public.nudges (org_id,token_id);

create policy nudges_select_visible on public.nudges
for select to authenticated
using (org_id = auth_org_id() and (employee_id = auth_employee_id() or has_role('hr','admin')));
grant select on public.nudges to authenticated;

create policy nudges_insert_hr_admin on public.nudges
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.nudges to authenticated;

create policy nudges_update_hr_admin on public.nudges
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.nudges to authenticated;

create policy nudges_delete_hr_admin on public.nudges
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.nudges to authenticated;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  recipient_employee_id uuid not null,
  channel notify_channel not null,
  subject text,
  body text,
  link_url text,
  sent_at timestamptz,
  provider_ref text,
  unique (org_id, id),
  foreign key (org_id,recipient_employee_id) references public.employees(org_id,id)
);

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;

create index on public.notifications (org_id);

create index on public.notifications (org_id,recipient_employee_id);
