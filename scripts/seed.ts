import { createAdminClient } from "@/lib/db/admin";
import { env, publicEnv } from "@/lib/env";
import {
  encryptField,
  hashForDuplicate,
  hashIdentifier,
  last4,
} from "@/lib/crypto/fields";
const org = "00000000-0000-4000-8000-000000000001";
const roles = ["admin", "hr", "payroll", "manager", "employee"] as const;
const names = [
  "Asha Admin",
  "Hari HR",
  "Pooja Payroll",
  "Manoj Manager",
  "Esha Employee",
];
const employeeId = (i: number) =>
  "10000000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
async function seed() {
  if (publicEnv.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:55321")
    throw new Error("Expected local HR Trust API");
  const client = createAdminClient();
  const deps = await client
    .from("departments")
    .select("id,name")
    .eq("org_id", org)
    .order("name")
    .throwOnError();
  const types = await client
    .from("leave_types")
    .select("id,annual_quota")
    .eq("org_id", org)
    .throwOnError();
  if (deps.data.length !== 4 || types.data.length !== 4)
    throw new Error("Apply seed.sql first");
  const users = await client.auth.admin.listUsers({ perPage: 1000 });
  if (users.error) throw users.error;
  for (let i = 0; i < 25; i++) {
    const role = roles[i],
      number = String(i + 1).padStart(3, "0"),
      id = employeeId(i);
    const email = (role ?? "fixture-" + number) + "@example.com";
    await client
      .from("employees")
      .upsert({
        id,
        employee_code: "DEMO-" + number,
        org_id: org,
        full_name: names[i] ?? "Nimbus Demo " + number,
        email,
        phone: "+919000000" + number,
        department_id: deps.data[i % 4]!.id,
        manager_id:
          i === 4 || (i >= 5 && i <= 11)
            ? employeeId(3)
            : i >= 12
              ? employeeId(1)
              : null,
      })
      .throwOnError();
    const pan = "ZZZZZ" + String(i + 1).padStart(4, "0") + "Z",
      bank = "000000000" + number,
      aadhaar = "000000000" + number;
    await client
      .from("employee_sensitive")
      .upsert({
        employee_id: id,
        org_id: org,
        pan_enc: encryptField(pan),
        pan_last4: last4(pan),
        pan_hash: hashIdentifier("pan", pan),
        aadhaar_enc: encryptField(aadhaar),
        aadhaar_last4: last4(aadhaar),
        bank_account_enc: encryptField(bank),
        bank_account_last4: last4(bank),
        bank_account_hash: hashForDuplicate(bank),
        ifsc: "DEMO0000000",
      })
      .throwOnError();
    // Deterministic verification dates so freshness scores and nudges have something to show.
    // Bank details age past their 180-day window for most demo employees.
    const ageDays: Record<string, number> = {
      full_name: 60 + ((i * 53) % 800),
      department: 60 + ((i * 53) % 800),
      email: 30 + ((i * 29) % 600),
      phone: 30 + ((i * 31) % 600),
      pan: 100 + ((i * 67) % 900),
      aadhaar: 100 + ((i * 71) % 900),
      bank_account: 150 + ((i * 41) % 260),
      ifsc: 150 + ((i * 43) % 260),
    };
    await client
      .from("field_provenance")
      .upsert(
        Object.entries(ageDays).map(([field_name, days]) => ({
          org_id: org,
          employee_id: id,
          field_name,
          source: "hr_edit" as const,
          confidence: "high" as const,
          verified_at: new Date(Date.now() - days * 86_400_000).toISOString(),
        })),
        { onConflict: "employee_id,field_name" },
      )
      .throwOnError();
    await client
      .from("salary_records")
      .upsert({
        id,
        org_id: org,
        employee_id: id,
        effective_from: "2025-01-01",
        gross_enc: encryptField(String(30000 + i * 100)),
        basic_enc: encryptField("20000"),
      })
      .throwOnError();
    // This year and next, so demo requests that cross the new year still have a balance.
    const thisYear = new Date().getUTCFullYear();
    for (const t of types.data)
      await client
        .from("leave_balances")
        .upsert(
          [thisYear, thisYear + 1].map((year) => ({
            org_id: org,
            employee_id: id,
            leave_type_id: t.id,
            year,
            balance: t.annual_quota ?? 0,
          })),
          { onConflict: "employee_id,leave_type_id,year" },
        )
        .throwOnError();
    if (role) {
      const existing = users.data.users.find((u) => u.email === email);
      const auth = existing
        ? await client.auth.admin.updateUserById(existing.id, {
            password: env.DEMO_PASSWORD,
          })
        : await client.auth.admin.createUser({
            email,
            password: env.DEMO_PASSWORD,
            email_confirm: true,
          });
      if (auth.error || !auth.data.user)
        throw new Error("Demo login setup failed");
      await client
        .from("profiles")
        .upsert({ id: auth.data.user.id, org_id: org, employee_id: id, role })
        .throwOnError();
    }
  }
  console.log("Seeded Nimbus Retail: 25 employees and 5 demo logins.");
}
void seed().catch(() => {
  console.error("Demo seed failed");
  process.exitCode = 1;
});
