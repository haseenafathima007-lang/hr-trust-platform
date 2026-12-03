create view public.v_report_employees with (security_invoker=true) as
select e.id,d.name as department,e.designation,e.location,e.status,e.date_of_joining,e.date_of_exit,e.manager_id from public.employees e left join public.departments d on d.id=e.department_id;
revoke all on public.v_report_employees from public,anon,authenticated;
grant select on public.v_report_employees to authenticated;

create view public.v_report_leave with (security_invoker=true) as
select l.employee_id,d.name as department,t.code as leave_type_code,l.start_date,l.end_date,l.days,l.status,l.created_at,l.decided_at from public.leave_requests l join public.employees e on e.id=l.employee_id left join public.departments d on d.id=e.department_id join public.leave_types t on t.id=l.leave_type_id;
revoke all on public.v_report_leave from public,anon,authenticated;
grant select on public.v_report_leave to authenticated;

create view public.v_report_attendance with (security_invoker=true) as
select a.employee_id,d.name as department,a.date,a.status from public.attendance a join public.employees e on e.id=a.employee_id left join public.departments d on d.id=e.department_id;
revoke all on public.v_report_attendance from public,anon,authenticated;
grant select on public.v_report_attendance to authenticated;
