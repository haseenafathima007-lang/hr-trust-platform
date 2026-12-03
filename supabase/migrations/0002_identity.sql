create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  settings jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.organizations enable row level security;
revoke all on public.organizations from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id),
  employee_id uuid,
  role app_role not null default 'employee',
  preferred_channel notify_channel not null default 'email',
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, employee_id)
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;

create index on public.profiles (org_id);

create function public.auth_org_id() returns uuid language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where id = auth.uid() and not disabled;
$$;

create function public.auth_role() returns app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and not disabled;
$$;

create function public.auth_employee_id() returns uuid language sql stable security definer set search_path = public as $$
  select employee_id from public.profiles where id = auth.uid() and not disabled;
$$;

create function public.has_role(variadic roles app_role[]) returns boolean language sql stable security definer set search_path = public as $$
  select public.auth_role() = any(roles);
$$;

revoke all on function auth_org_id() from public, anon;
grant execute on function auth_org_id() to authenticated;

revoke all on function auth_role() from public, anon;
grant execute on function auth_role() to authenticated;

revoke all on function auth_employee_id() from public, anon;
grant execute on function auth_employee_id() to authenticated;

revoke all on function has_role(app_role[]) from public, anon;
grant execute on function has_role(app_role[]) to authenticated;

create policy organizations_select_visible on public.organizations
for select to authenticated
using (id = auth_org_id());
grant select on public.organizations to authenticated;

create policy profiles_select_visible on public.profiles
for select to authenticated
using (org_id = auth_org_id() and (id = auth.uid() or has_role('hr','admin')));
grant select on public.profiles to authenticated;
