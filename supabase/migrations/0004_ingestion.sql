create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  uploaded_by uuid,
  status batch_status not null default 'uploaded',
  column_mapping jsonb,
  stats jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (org_id, id),
  foreign key (org_id,uploaded_by) references public.employees(org_id,id)
);

alter table public.import_batches enable row level security;
revoke all on public.import_batches from public, anon, authenticated;

create index on public.import_batches (org_id);

create index on public.import_batches (org_id,uploaded_by);

create table public.import_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  batch_id uuid not null,
  file_name text not null,
  mime_type text,
  storage_path text not null,
  kind text check(kind in ('sheet','scan')),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,batch_id) references public.import_batches(org_id,id)
);

alter table public.import_files enable row level security;
revoke all on public.import_files from public, anon, authenticated;

create index on public.import_files (org_id);

create index on public.import_files (org_id,batch_id);

create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  batch_id uuid not null,
  file_id uuid not null,
  row_number integer not null check(row_number >= 1),
  raw jsonb,
  normalized jsonb,
  validation_errors jsonb,
  cluster_key text,
  matched_employee_id uuid,
  match_score numeric(4,3) check(match_score between 0 and 1),
  status row_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,batch_id) references public.import_batches(org_id,id),
  foreign key (org_id,file_id) references public.import_files(org_id,id),
  foreign key (org_id,matched_employee_id) references public.employees(org_id,id)
);

alter table public.import_rows enable row level security;
revoke all on public.import_rows from public, anon, authenticated;

create index on public.import_rows (org_id);

create index on public.import_rows (org_id,batch_id);

create index on public.import_rows (org_id,file_id);

create index on public.import_rows (org_id,matched_employee_id);

create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  batch_id uuid not null,
  row_id uuid not null,
  candidate_employee_id uuid,
  score numeric(4,3) check(score between 0 and 1),
  conflicts jsonb,
  status text not null check(status in ('open','resolved')),
  resolution text check(resolution in ('linked','created','discarded')),
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,batch_id) references public.import_batches(org_id,id),
  foreign key (org_id,row_id) references public.import_rows(org_id,id),
  foreign key (org_id,candidate_employee_id) references public.employees(org_id,id),
  foreign key (org_id,resolved_by) references public.employees(org_id,id)
);

alter table public.review_items enable row level security;
revoke all on public.review_items from public, anon, authenticated;

create index on public.review_items (org_id);

create index on public.review_items (org_id,batch_id);

create index on public.review_items (org_id,row_id);

create index on public.review_items (org_id,candidate_employee_id);

create index on public.review_items (org_id,resolved_by);

create table public.merge_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  row_id uuid,
  action text not null check(action in ('auto_link','link','create','undo')),
  before jsonb,
  after jsonb,
  actor_id uuid,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id,employee_id) references public.employees(org_id,id),
  foreign key (org_id,row_id) references public.import_rows(org_id,id),
  foreign key (org_id,actor_id) references public.employees(org_id,id)
);

alter table public.merge_log enable row level security;
revoke all on public.merge_log from public, anon, authenticated;

create index on public.merge_log (org_id);

create index on public.merge_log (org_id,employee_id);

create index on public.merge_log (org_id,row_id);

create index on public.merge_log (org_id,actor_id);

create policy import_batches_select_visible on public.import_batches
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.import_batches to authenticated;

create policy import_batches_insert_hr_admin on public.import_batches
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.import_batches to authenticated;

create policy import_batches_update_hr_admin on public.import_batches
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.import_batches to authenticated;

create policy import_batches_delete_hr_admin on public.import_batches
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.import_batches to authenticated;

create policy import_files_select_visible on public.import_files
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.import_files to authenticated;

create policy import_files_insert_hr_admin on public.import_files
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.import_files to authenticated;

create policy import_files_update_hr_admin on public.import_files
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.import_files to authenticated;

create policy import_files_delete_hr_admin on public.import_files
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.import_files to authenticated;

create policy import_rows_select_visible on public.import_rows
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.import_rows to authenticated;

create policy import_rows_insert_hr_admin on public.import_rows
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.import_rows to authenticated;

create policy import_rows_update_hr_admin on public.import_rows
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.import_rows to authenticated;

create policy import_rows_delete_hr_admin on public.import_rows
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.import_rows to authenticated;

create policy review_items_select_visible on public.review_items
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.review_items to authenticated;

create policy review_items_insert_hr_admin on public.review_items
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.review_items to authenticated;

create policy review_items_update_hr_admin on public.review_items
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.review_items to authenticated;

create policy review_items_delete_hr_admin on public.review_items
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.review_items to authenticated;

create policy merge_log_select_visible on public.merge_log
for select to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant select on public.merge_log to authenticated;

create policy merge_log_insert_hr_admin on public.merge_log
for insert to authenticated
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant insert on public.merge_log to authenticated;

create policy merge_log_update_hr_admin on public.merge_log
for update to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')))
with check (org_id = auth_org_id() and (has_role('hr','admin')));
grant update on public.merge_log to authenticated;

create policy merge_log_delete_hr_admin on public.merge_log
for delete to authenticated
using (org_id = auth_org_id() and (has_role('hr','admin')));
grant delete on public.merge_log to authenticated;
