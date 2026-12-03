create extension if not exists pgcrypto with schema extensions;

create type app_role        as enum ('employee','manager','hr','payroll','admin');
create type employee_status as enum ('active','exited');
create type source_type     as enum ('import_sheet','import_ocr','self_service','nudge','hr_edit','system');
create type confidence      as enum ('high','medium','low');
create type batch_status    as enum ('uploaded','mapping','processing','review','completed','failed');
create type row_status      as enum ('pending','auto_linked','in_review','created','linked','discarded','error');
create type leave_status    as enum ('submitted','auto_approved','pending','escalated','approved','rejected','cancelled');
create type attendance_status as enum ('present','absent','half_day','leave','holiday','weekly_off');
create type flag_severity   as enum ('critical','warning');
create type access_action   as enum ('view','reveal','export','denied');
create type notify_channel  as enum ('email','whatsapp','sms','console');
create type change_status   as enum ('pending','approved','rejected');

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
