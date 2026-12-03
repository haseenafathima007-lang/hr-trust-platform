import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, test, expect } from "vitest";
import {
  localClients,
  resetFixtures,
  roles,
  sql,
  type Role,
} from "../helpers/db";

type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
const org = randomUUID();
const other = randomUUID();
let outsider: Actor;
const tables = [
  "employees",
  "employee_sensitive",
  "salary_records",
  "leave_requests",
  "import_batches",
  "payroll_flags",
  "audit_log",
  "access_log",
] as const;
const key = (table: string) =>
  table === "employee_sensitive" ? "employee_id" : "id";

beforeAll(async () => {
  resetFixtures(org, other);
  const api = localClients();
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture A'),('${other}','RLS fixture B')`,
  );
  for (const role of roles) actors[role] = await api.user(role, org);
  outsider = await api.user("hr", other);
  const foreignEmployee = outsider.employee,
    foreignType = randomUUID(),
    foreignCheck = randomUUID();
  sql(`insert into employee_sensitive(org_id,employee_id) values ('${other}','${foreignEmployee}');
    insert into salary_records(org_id,employee_id,effective_from,gross_enc) values ('${other}','${foreignEmployee}',current_date,'fixture');
    insert into leave_types(org_id,id,code,name) values ('${other}','${foreignType}','CL','Fixture');
    insert into leave_requests(org_id,employee_id,leave_type_id,start_date,end_date,days) values ('${other}','${foreignEmployee}','${foreignType}',current_date,current_date,1);
    insert into import_batches(org_id) values ('${other}');
    insert into payroll_checks(id,org_id,period,status) values ('${foreignCheck}','${other}','2026-01-01','running');
    insert into payroll_flags(org_id,employee_id,check_id,code,severity) values ('${other}','${foreignEmployee}','${foreignCheck}','FIXTURE','critical');
    select append_audit('${other}',null,'fixture',null,'create',null,null);
    select append_access('${other}',null,'${foreignEmployee}','pan','view',null);`);
  const type = randomUUID(),
    check = randomUUID();
  sql(`update employees set manager_id='${actors.manager.employee}' where id='${actors.employee.employee}';
    insert into leave_types(id,org_id,code,name) values ('${type}','${org}','CL','Casual');
    insert into payroll_checks(id,org_id,period,status) values ('${check}','${org}','2026-01-01','running');
    insert into payroll_flags(org_id,check_id,employee_id,code,severity) values ('${org}','${check}','${actors.employee.employee}','DEMO','warning');
    insert into import_batches(org_id) values ('${org}');
    insert into employee_sensitive(employee_id,org_id) select id,org_id from employees where org_id='${org}';
    insert into salary_records(org_id,employee_id,effective_from,gross_enc) select org_id,id,current_date,'fixture-ciphertext' from employees where org_id='${org}';
    insert into leave_requests(org_id,employee_id,leave_type_id,start_date,end_date,days) select org_id,id,'${type}',current_date,current_date,1 from employees where org_id='${org}';
    select append_access(org_id,null,id,'pan','view',null) from employees where org_id='${org}';`);
  const employee = actors.employee.employee,
    manager = actors.manager.employee;
  const batch = randomUUID(),
    file = randomUUID(),
    row = randomUUID(),
    token = randomUUID();
  sql(`insert into departments(org_id,name) values ('${org}','Fixture');
    insert into field_provenance(org_id,employee_id,field_name,source) values ('${org}','${employee}','designation','system');
    insert into change_requests(org_id,employee_id,field_name) values ('${org}','${employee}','ifsc');
    update import_batches set id='${batch}' where org_id='${org}';
    insert into import_files(id,org_id,batch_id,file_name,storage_path) values ('${file}','${org}','${batch}','demo.csv','fixture');
    insert into import_rows(id,org_id,batch_id,file_id,row_number) values ('${row}','${org}','${batch}','${file}',1);
    insert into review_items(org_id,batch_id,row_id,status) values ('${org}','${batch}','${row}','open');
    insert into merge_log(org_id,employee_id,row_id,action) values ('${org}','${employee}','${row}','create');
    insert into policy_rules(org_id,name,priority,rule) values ('${org}','Fixture',1,'{"action":"route_to_hr","when":{}}');
    insert into leave_balances(org_id,employee_id,leave_type_id,year,balance) values ('${org}','${employee}','${type}',2026,1);
    insert into action_tokens(id,org_id,purpose,subject_id,recipient_employee_id,token_hash,expires_at) values ('${token}','${org}','nudge','${employee}','${employee}',encode(extensions.digest('fixture','sha256'),'hex'),now()+interval '72 hours');
    insert into delegations(org_id,approver_id,delegate_id,start_date,end_date) values ('${org}','${manager}','${employee}',current_date,current_date);
    insert into attendance(org_id,employee_id,date,status) values ('${org}','${employee}',current_date,'present');
    insert into holidays(org_id,date,name) values ('${org}',current_date,'Fixture');
    insert into payroll_exports(org_id,check_id,format) values ('${org}','${check}','generic');
    insert into nudges(org_id,employee_id,field_name) values ('${org}','${employee}','phone');
    insert into notifications(org_id,recipient_employee_id,channel) values ('${org}','${employee}','console');
    insert into offboarding(org_id,employee_id,exit_date) values ('${org}','${employee}',current_date);
    insert into report_queries(org_id,actor_id,allowed) values ('${org}','${employee}',true);`);
  for (let i = 0; i < 3; i++) {
    const { error } = await api.service.rpc("append_audit", {
      p_org_id: org,
      p_actor_id: null,
      p_entity: "fixture",
      p_entity_id: null,
      p_action: "create",
      p_before: null,
      p_after: { i },
    });
    expect(error).toBeNull();
  }
}, 120000);
afterAll(() => resetFixtures(org, other));

for (const role of roles) {
  for (const table of tables) {
    test(`${role} sees only permitted ${table} rows`, async () => {
      const { client } = actors[role];
      const { data, error } = await client
        .from(table)
        .select(key(table))
        .eq("org_id", org);
      expect(error).toBeNull();
      const privileged = role === "hr" || role === "admin";
      const staff = privileged || role === "payroll";
      const expected = {
        employees: staff ? 5 : role === "manager" ? 2 : 1,
        employee_sensitive: staff ? 5 : 1,
        salary_records: staff ? 5 : 0,
        leave_requests: staff ? 5 : role === "manager" ? 2 : 1,
        import_batches: privileged ? 1 : 0,
        payroll_flags: staff ? 1 : 0,
        audit_log: privileged ? 3 : 0,
        access_log: privileged ? 5 : 1,
      };
      expect(data).toHaveLength(expected[table]);
      const foreign = await client
        .from(table)
        .select(key(table))
        .eq("org_id", other);
      expect(foreign.error).toBeNull();
      expect(foreign.data).toEqual([]);
    });
  }
  for (const table of ["audit_log", "access_log"]) {
    test(`${role} cannot mutate ${table} directly`, async () => {
      const query = actors[role].client.from(table);
      for (const result of [
        await query.insert({ org_id: org }),
        await query.update({ prev_hash: "invalid" }).eq("org_id", org),
        await query.delete().eq("org_id", org),
      ]) {
        expect(result.error?.code).toBe("42501");
      }
    });
  }
}

test("foreign HR cannot read organization A through any base table", async () => {
  const names = sql(
    "select tablename from pg_tables where schemaname='public'",
  ).split("\n");
  for (const table of names) {
    const field = table === "organizations" ? "id" : "org_id";
    const result = await outsider.client
      .from(table)
      .select(field)
      .eq(field, org);
    if (result.error) expect(result.error.code, table).toBe("42501");
    else expect(result.data, table).toEqual([]);
  }
});

test("all three audit entries link and independently hash their content", () => {
  const checks = sql(`set timezone='UTC';
    select (prev_hash=coalesce(lag(hash) over(order by id),'GENESIS') and
      hash=encode(extensions.digest(prev_hash || (to_jsonb(a)-'id'-'prev_hash'-'hash')::text,'sha256'),'hex'))
    from public.audit_log a where org_id='${org}' order by id;`);
  expect(checks.split("\n").slice(-3)).toEqual(["t", "t", "t"]);
});

test("manager receives own mask and a logged denial for a direct report", async () => {
  const { client, employee } = actors.manager;
  const own = await client.rpc("masked_identifiers", { target: employee });
  expect(own.error).toBeNull();
  expect(own.data).toHaveLength(1);
  const denied = await client.rpc("masked_identifiers", {
    target: actors.employee.employee,
  });
  expect(denied.error).toBeNull();
  expect(denied.data).toEqual([]);
  expect(
    sql(
      `select count(*) from access_log where actor_id='${employee}' and action='denied'`,
    ),
  ).toBe("3");
});

test("manager and payroll queries cannot select private employee columns", async () => {
  for (const actor of [actors.manager, actors.payroll]) {
    const raw = await actor.client.from("employees").select("address");
    expect(raw.error?.code).toBe("42501");
    const filtered = await actor.client.rpc("employee_private_details", {
      target: actors.employee.employee,
    });
    expect(filtered.error).toBeNull();
    expect(filtered.data).toEqual([]);
  }
});

const otherTables = {
  organizations: roles,
  profiles: roles,
  departments: roles,
  field_provenance: ["employee", "hr", "admin"],
  change_requests: ["employee", "hr", "admin"],
  import_files: ["hr", "admin"],
  import_rows: ["hr", "admin"],
  review_items: ["hr", "admin"],
  merge_log: ["hr", "admin"],
  leave_types: roles,
  policy_rules: roles,
  holidays: roles,
  leave_balances: ["employee", "manager", "hr", "payroll", "admin"],
  action_tokens: [],
  delegations: ["manager", "employee", "hr", "admin"],
  attendance: roles,
  payroll_checks: ["hr", "admin", "payroll"],
  payroll_exports: ["hr", "admin", "payroll"],
  nudges: ["employee", "hr", "admin"],
  notifications: [],
  offboarding: ["hr", "admin"],
  report_queries: ["employee", "hr", "admin"],
} satisfies Record<string, readonly Role[]>;

for (const role of roles) {
  test(`${role} enforces fixture visibility on the remaining tables`, async () => {
    const actor = actors[role];
    for (const [table, allowed] of Object.entries(otherTables)) {
      const field = table === "organizations" ? "id" : "org_id";
      for (const tenant of [org, other]) {
        const result = await actor.client
          .from(table)
          .select(field)
          .eq(field, tenant);
        if (tenant === org && (allowed as readonly Role[]).includes(role)) {
          expect(result.error, table).toBeNull();
          expect(result.data?.length, table).toBeGreaterThan(0);
        } else if (result.error) {
          expect(result.error.code, table).toBe("42501");
        } else {
          expect(result.data, table).toEqual([]);
        }
      }
    }
  });
}

test("payroll cannot override flags and HR must supply a reason", async () => {
  // Since migration 0015 no role updates payroll_flags directly; HR/admin override through
  // override_payroll_flag(), which requires a reason of at least 15 characters (PAY-4).
  const payload = {
    resolved: true,
    overridden_by: actors.hr.employee,
    override_reason: "Reviewed fixture",
  };
  for (const role of ["payroll", "hr"] as const) {
    const direct = await actors[role].client
      .from("payroll_flags")
      .update(payload)
      .eq("org_id", org)
      .select("id");
    expect(direct.error?.code, role).toBe("42501");
  }
  const flag = sql(
    `select id from payroll_flags where org_id='${org}' limit 1`,
  );
  const byPayroll = await actors.payroll.client.rpc("override_payroll_flag", {
    p_flag: flag,
    p_reason: "Reviewed by payroll team",
  });
  expect(byPayroll.error?.code).toBe("42501");
  const missing = await actors.hr.client.rpc("override_payroll_flag", {
    p_flag: flag,
    p_reason: " ",
  });
  expect(missing.error?.code).toBe("22023");
  const approved = await actors.hr.client.rpc("override_payroll_flag", {
    p_flag: flag,
    p_reason: "Reviewed fixture with the store",
  });
  expect(approved.error).toBeNull();
  expect(sql(`select resolved from payroll_flags where id='${flag}'`)).toBe(
    "t",
  );
});

test("anonymous users have no privileges on application tables or reporting views", () => {
  const exposed =
    sql(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','v')
    and (has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE,TRIGGER'))`);
  expect(exposed).toBe("");
});

test("imports storage enforces the tenant prefix and staff role", async () => {
  const path = `${org}/${randomUUID()}.csv`;
  const staff = actors.hr.client.storage.from("imports");
  const uploaded = await staff.upload(
    path,
    new Blob(["fixture"], { type: "text/csv" }),
  );
  expect(uploaded.error).toBeNull();
  try {
    expect((await staff.download(path)).error).toBeNull();
    for (const actor of [outsider, actors.employee]) {
      expect(
        (await actor.client.storage.from("imports").download(path)).error,
      ).toBeTruthy();
      expect(
        (
          await actor.client.storage
            .from("imports")
            .upload(`${org}/${randomUUID()}.csv`, new Blob(["fixture"]))
        ).error,
      ).toBeTruthy();
    }
  } finally {
    expect(
      (await localClients().service.storage.from("imports").remove([path]))
        .error,
    ).toBeNull();
  }
});
