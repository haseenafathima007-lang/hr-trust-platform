import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const container = "supabase_db_hr-trust-platform";
export const roles = ["employee", "manager", "hr", "payroll", "admin"] as const;
export type Role = (typeof roles)[number];

export function sql(statement: string) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-XAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: statement, encoding: "utf8" },
  ).trim();
}

// Delete only tenants allocated by this test process, in foreign-key order.
export function resetFixtures(...ids: string[]) {
  if (!ids.length || ids.some((id) => !/^[0-9a-f-]{36}$/.test(id)))
    throw new Error("Expected fixture IDs");
  const tenants = ids.map((id) => "'" + id + "'").join(",");
  const tables = [
    "report_queries",
    "offboarding",
    "access_log",
    "audit_log",
    "notifications",
    "nudges",
    "payroll_exports",
    "payroll_flags",
    "payroll_checks",
    "salary_records",
    "holidays",
    "attendance",
    "delegations",
    "action_tokens",
    "leave_requests",
    "leave_balances",
    "policy_rules",
    "leave_types",
    "merge_log",
    "review_items",
    "import_rows",
    "import_files",
    "import_batches",
    "change_requests",
    "field_provenance",
    "employee_sensitive",
    "profiles",
    "employees",
    "departments",
  ];
  sql(`begin;
 do $$ begin if exists(select from organizations where id in (${tenants}) and name not like 'RLS fixture %')
 then raise exception 'Expected fixture tenant'; end if; end $$;
 delete from auth.users where id in (select id from profiles where org_id in (${tenants})) and email like 'rls-%@example.com';
 ${tables.map((t) => `delete from public.${t} where org_id in (${tenants});`).join("\n")}
 delete from organizations where id in (${tenants}); commit;`);
}

export function localClients() {
  const status = JSON.parse(
    execFileSync("supabase", ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (status.API_URL !== "http://127.0.0.1:55321")
    throw new Error("Expected the isolated local Supabase API");
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(
    status.API_URL,
    status.SERVICE_ROLE_KEY,
    options,
  );
  async function user(role: Role, org: string) {
    const employee = randomUUID();
    const email = `rls-${randomUUID()}@example.com`;
    const password = randomUUID();
    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw new Error("Failed to create fixture user");
    sql(`insert into employees(id,org_id,full_name) values ('${employee}','${org}','Fixture ${role}');
       insert into profiles(id,org_id,employee_id,role) values ('${data.user.id}','${org}','${employee}','${role}');`);
    const client = createClient(status.API_URL, status.ANON_KEY, options);
    const login = await client.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    return { client, employee, org, role };
  }
  return { service, user };
}
