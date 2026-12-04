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
        date_of_joining: joiningDate(i),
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
      // Planted DUPLICATE_BANK: DEMO-012 shares DEMO-011's bank account (see docs/DEMO_SCRIPT.md).
      bank = "000000000" + (i === 11 ? "011" : number),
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
  await seedPayrollInputs(client);
  console.log(
    "Seeded Nimbus Retail: 25 employees, 1 new joiner and 5 demo logins.",
  );
}
/**
 * Demo joining dates for the reports (Phase 7): the five demo logins joined in earlier years, the
 * rest across this year's earlier months. Never in the current month, so the only joiner this month
 * stays Jaya (Phase 5 payroll story).
 */
function joiningDate(i: number): string {
  const [y, m] = istToday().split("-").map(Number) as [number, number];
  if (i < 5) return `${y - 3 + (i % 3)}-${pad2(((i * 2) % 12) + 1)}-10`;
  const months = m > 1 ? m - 1 : 12;
  const year = m > 1 ? y : y - 1;
  return `${year}-${pad2(((i - 5) % months) + 1)}-${pad2(1 + ((i * 7) % 27))}`;
}

// ---------- payroll inputs (Phase 5 demo) ----------

const JOINER = employeeId(25);
const HR = employeeId(1);
const ESHA = employeeId(4);
const OUTLIER = employeeId(7);
const pad2 = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Today's date in India. */
function istToday() {
  return isoDay(new Date(Date.now() + 330 * 60_000));
}
function monthStart(offset = 0) {
  const [y, m] = istToday().split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-01`;
}

/**
 * Attendance for this month (mostly present), 3 months of approved salary history, a new joiner
 * with no bank details or PAN, and Esha absent 2 working days with no leave. With the bank account
 * shared by DEMO-011 and DEMO-012 this gives exactly 3 critical stories. Set
 * SEED_PLANT_SALARY_ISSUE=true to add a 4th: an unapproved +40% salary change this month.
 */
async function seedPayrollInputs(client: ReturnType<typeof createAdminClient>) {
  const plantSalaryIssue = process.env.SEED_PLANT_SALARY_ISSUE === "true";
  const thisMonth = monthStart(0);
  const today = istToday();
  const holidays = new Set(
    (
      (
        await client
          .from("holidays")
          .select("date")
          .eq("org_id", org)
          .throwOnError()
      ).data ?? []
    ).map((h) => h.date),
  );
  const working: string[] = [];
  for (
    let d = new Date(`${thisMonth}T00:00:00Z`);
    isoDay(d).slice(0, 7) === thisMonth.slice(0, 7);
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const day = isoDay(d);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !holidays.has(day))
      working.push(day);
  }
  // Up to today, but always at least the first two working days so Esha's absences exist.
  const recorded = working.filter((d, i) => d <= today || i < 2);
  const dept = (
    await client
      .from("departments")
      .select("id")
      .eq("org_id", org)
      .eq("name", "Store North")
      .single()
      .throwOnError()
  ).data;

  // New joiner this month: no employee_sensitive row (MISSING_BANK critical, JOINER_NO_DOCS warning).
  await client
    .from("employees")
    .upsert({
      id: JOINER,
      org_id: org,
      employee_code: "DEMO-026",
      full_name: "Jaya Joiner",
      email: "jaya.joiner@example.com",
      phone: "+919000000026",
      department_id: dept?.id ?? null,
      manager_id: HR,
      date_of_joining: working[0] ?? thisMonth,
    })
    .throwOnError();

  const people = [
    ...Array.from({ length: 25 }, (_, i) => employeeId(i)),
    JOINER,
  ];
  await client
    .from("attendance")
    .upsert(
      people.flatMap((emp) =>
        recorded.map((date, i) => ({
          org_id: org,
          employee_id: emp,
          date,
          status: (emp === ESHA && i < 2 ? "absent" : "present") as
            "absent" | "present",
          source: "system" as const,
        })),
      ),
      { onConflict: "employee_id,date" },
    )
    .throwOnError();

  // Salary: the 3 previous months for everyone (approved by HR), the joiner from this month.
  const salaryId = (i: number, m: number) =>
    `30000000-0000-4000-8${m}00-${String(i + 1).padStart(12, "0")}`;
  const rows = [];
  for (let i = 0; i < 25; i++) {
    const gross = 30000 + i * 100;
    for (const m of [1, 2, 3])
      rows.push({
        id: salaryId(i, m),
        org_id: org,
        employee_id: employeeId(i),
        effective_from: monthStart(-m),
        gross_enc: encryptField(String(gross)),
        basic_enc: encryptField("20000"),
        approved_by: HR,
        approval_ref: "Demo seed",
      });
  }
  // +40% this month for DEMO-008: approved by default (PAY_OUTLIER warning only); unapproved when planted.
  rows.push({
    id: salaryId(7, 0),
    org_id: org,
    employee_id: OUTLIER,
    effective_from: thisMonth,
    gross_enc: encryptField(String(Math.round((30000 + 7 * 100) * 1.4))),
    basic_enc: encryptField("28000"),
    approved_by: plantSalaryIssue ? null : HR,
    approval_ref: plantSalaryIssue ? null : "Demo seed",
  });
  rows.push({
    id: salaryId(25, 0),
    org_id: org,
    employee_id: JOINER,
    effective_from: thisMonth,
    gross_enc: encryptField("28000"),
    basic_enc: encryptField("18000"),
    approved_by: HR,
    approval_ref: "Offer letter",
  });
  // Phase 1 stored one record per employee with id = employee id; replace it with the history above.
  await client
    .from("salary_records")
    .delete()
    .eq("org_id", org)
    .in(
      "id",
      Array.from({ length: 25 }, (_, i) => employeeId(i)),
    )
    .throwOnError();
  await client.from("salary_records").upsert(rows).throwOnError();
}

void seed().catch(() => {
  console.error("Demo seed failed");
  process.exitCode = 1;
});
