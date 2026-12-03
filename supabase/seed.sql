-- Fixed IDs keep the local SQL and TypeScript seed steps repeatable.
insert into organizations(id,name,settings) values
('00000000-0000-4000-8000-000000000001','Nimbus Retail Pvt Ltd',
'{"country":"IN","holidays":["2026-02-04","2026-06-17","2026-10-08"],"retention":{"payrollYears":8,"personalYears":1}}');
insert into holidays(org_id,date,name)
select id,day::date,'Nimbus demo holiday' from organizations cross join lateral jsonb_array_elements_text(settings->'holidays') as days(day)
where id='00000000-0000-4000-8000-000000000001';
insert into departments(org_id,name) select '00000000-0000-4000-8000-000000000001',unnest(array['Head Office','Store North','Store South','Store East']);
insert into leave_types(org_id,code,name,annual_quota) values
('00000000-0000-4000-8000-000000000001','CL','Casual leave',12),
('00000000-0000-4000-8000-000000000001','SL','Sick leave',10),
('00000000-0000-4000-8000-000000000001','EL','Earned leave',15),
('00000000-0000-4000-8000-000000000001','LOP','Loss of pay',0);
insert into policy_rules(org_id,name,priority,rule) values
('00000000-0000-4000-8000-000000000001','One-day casual leave',1,
'{"action":"auto_approve","when":{"leaveTypes":["CL"],"maxDays":1,"requireBalance":true,"maxTeamOnLeavePct":30}}');
