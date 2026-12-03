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

// Only truncate the disposable fixture tenants in this project's local test database.
// Refuse a reset if any organization outside the test namespace is present.
export function resetFixtures() {
  sql(`begin;
    lock public.organizations in access exclusive mode;
    do $$ begin
      if exists(select from public.organizations where name not like 'RLS fixture %') then
        raise exception 'Refusing to truncate non-fixture organizations';
      end if;
    end $$;
    truncate public.organizations restart identity cascade;
    delete from auth.users where email ~ '^rls-[0-9a-f-]+@example[.]com$';
    commit;`);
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
