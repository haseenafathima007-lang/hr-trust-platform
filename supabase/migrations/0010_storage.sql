insert into storage.buckets (id,name,public) values ('imports','imports',false);

create policy imports_insert_hr_admin on storage.objects for insert to authenticated
with check (bucket_id='imports' and (storage.foldername(name))[1]=public.auth_org_id()::text and public.has_role('hr','admin'));

create policy imports_select_hr_admin on storage.objects for select to authenticated
using (bucket_id='imports' and (storage.foldername(name))[1]=public.auth_org_id()::text and public.has_role('hr','admin'));
