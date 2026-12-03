import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, test } from "vitest";
import type { Database } from "@/lib/db/types";
import {
  canExport,
  exportCsv,
  getCheck,
  overrideFlag,
  runCheck,
  type PayrollContext,
} from "@/lib/payroll/service";
import { sql } from "./helpers/db";

// Runs on the seeded demo organization (pnpm db:reset), which holds the planted payroll problems.
const ORG = "00000000-0000-4000-8000-000000000001";
const id = (n: number) =>
  "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const ESHA = id(5);
const JAYA = id(26);
const DUP_A = id(11);
const DUP_B = id(12);
const OUTLIER = id(8);
const month = sql(
  `select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`,
);

async function signIn(
  email: string,
  role: PayrollContext["role"],
): Promise<PayrollContext> {
  const client = createClient<Database>(
    "http://127.0.0.1:55321",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { error } = await client.auth.signInWithPassword({
    email,
    password: process.env.DEMO_PASSWORD as string,
  });
  if (error) throw error;
  const employeeId = sql(
    `select p.employee_id from profiles p join auth.users u on u.id=p.id where u.email='${email}'`,
  );
  return {
    supabase: client as SupabaseClient<Database>,
    orgId: ORG,
    employeeId,
    role,
  };
}

let payroll: PayrollContext, hr: PayrollContext;
let checkId: string;

beforeAll(async () => {
  payroll = await signIn("payroll@example.com", "payroll");
  hr = await signIn("hr@example.com", "hr");
}, 60_000);

describe("pre-payroll check on seed data", () => {
  test("yields exactly the planted critical flags: 4 flags, 3 issues", async () => {
    const grossReadsBefore = Number(
      sql(
        `select count(*) from access_log where org_id='${ORG}' and field_name='gross' and reason like 'Pre-payroll outlier check%'`,
      ),
    );
    const result = await runCheck(payroll, month);
    checkId = result.id;
    const { flags, check } = await getCheck(payroll, checkId);
    const critical = flags
      .filter((f) => f.severity === "critical")
      .map((f) => `${f.code}:${f.employee_id}`)
      .sort();
    expect(critical).toEqual(
      [
        `ABSENT_NO_LEAVE:${ESHA}`,
        `DUPLICATE_BANK:${DUP_A}`,
        `DUPLICATE_BANK:${DUP_B}`,
        `MISSING_BANK:${JAYA}`,
      ].sort(),
    );
    expect(check.stats).toMatchObject({
      critical: 4,
      critical_issues: 3,
      employees: 26,
    });
    const warnings = flags.filter((f) => f.severity === "warning");
    expect(warnings.map((f) => `${f.code}:${f.employee_id}`)).toEqual(
      expect.arrayContaining([
        `JOINER_NO_DOCS:${JAYA}`,
        `PAY_OUTLIER:${OUTLIER}`,
      ]),
    );
    expect(flags.find((f) => f.code === "ABSENT_NO_LEAVE")?.message).toMatch(
      /^Absent on .+ with no approved leave$/,
    );
    expect(
      flags.find((f) => f.code === "DUPLICATE_BANK" && f.employee_id === DUP_A)
        ?.message,
    ).toBe("Shares a bank account with Nimbus Demo 012");
    expect(flags.find((f) => f.code === "PAY_OUTLIER")?.message).toContain(
      "40% higher",
    );
    // The run is audit-logged; the outlier check logs one access row for the run, not one per employee.
    expect(
      Number(
        sql(
          `select count(*) from audit_log where entity_id='${checkId}' and action='payroll_check_run'`,
        ),
      ),
    ).toBe(1);
    expect(
      Number(
        sql(
          `select count(*) from access_log where org_id='${ORG}' and field_name='gross' and reason like 'Pre-payroll outlier check%'`,
        ),
      ),
    ).toBe(grossReadsBefore + 1);
  }, 60_000);

  test("export is blocked while critical flags are open", async () => {
    expect(await canExport(payroll, checkId)).toEqual({
      ok: false,
      verified: true,
      blockers: 4,
      blockingIssues: 3,
    });
    await expect(exportCsv(payroll, checkId, "generic")).rejects.toMatchObject({
      status: 409,
      // 4 critical flags, but the shared bank account is one issue (as on the check page).
      message: "3 critical issues block export. Fix or override them first.",
    });
    expect(
      Number(
        sql(`select count(*) from payroll_exports where check_id='${checkId}'`),
      ),
    ).toBe(0);
  });

  test("only HR overrides, with a 15+ character reason; payroll cannot resolve flags directly", async () => {
    const { flags } = await getCheck(payroll, checkId);
    const first = flags.find(
      (f) => f.severity === "critical",
    ) as (typeof flags)[number];
    await expect(
      overrideFlag(payroll, first.id, { reason: "Payroll wants this gone" }),
    ).rejects.toMatchObject({ status: 403 });
    // Validation error (the route handler turns it into 422 VALIDATION_FAILED).
    await expect(
      overrideFlag(hr, first.id, { reason: "too short" }),
    ).rejects.toThrow("at least 15 characters");
    // And the database refuses a short reason even if the app check were skipped.
    const rpc = await hr.supabase.rpc("override_payroll_flag", {
      p_flag: first.id,
      p_reason: "too short",
    });
    expect(rpc.error?.code).toBe("22023");
    const direct = await hr.supabase
      .from("payroll_flags")
      .update({ resolved: true })
      .eq("id", first.id)
      .select("id");
    expect(direct.error?.code ?? `updated ${direct.data?.length}`).toBe(
      "42501",
    );
  });

  test("override all criticals → export succeeds, logs one export row per employee, contains no ciphertext", async () => {
    const { flags } = await getCheck(payroll, checkId);
    for (const f of flags.filter((x) => x.severity === "critical"))
      await overrideFlag(hr, f.id, {
        reason: "Verified with store manager, fixing next cycle",
      });
    expect(
      Number(
        sql(
          `select count(*) from audit_log where action='payroll_flag_overridden' and after->>'check_id'='${checkId}'`,
        ),
      ),
    ).toBe(4);
    expect((await canExport(payroll, checkId)).ok).toBe(true);

    const exportRows = () =>
      Number(
        sql(
          `select count(*) from access_log where org_id='${ORG}' and action='export' and reason='Payroll export ${month} generic'`,
        ),
      );
    const before = exportRows();
    const generic = await exportCsv(payroll, checkId, "generic");
    expect(generic.rowCount).toBe(26);
    // One 'export' row per exported employee, each about a different employee.
    expect(exportRows()).toBe(before + 26);
    expect(
      Number(
        sql(
          `select count(distinct subject_employee_id) from (select subject_employee_id from access_log where org_id='${ORG}' and action='export' order by id desc limit 26) x`,
        ),
      ),
    ).toBe(26);
    expect(
      Number(
        sql(
          `select row_count from payroll_exports where check_id='${checkId}' and format='generic'`,
        ),
      ),
    ).toBe(26);

    const lines = generic.csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "employee_code,full_name,department,date_of_joining,date_of_exit,working_days,present_days,paid_leave_days,lop_days,monthly_gross,bank_account,ifsc,pan",
    );
    expect(lines).toHaveLength(27);
    const esha = lines.find((l) => l.startsWith("DEMO-005,")) as string;
    expect(esha).toContain(",000000000005,DEMO0000000,ZZZZZ0005Z");
    const outlier = lines.find((l) => l.startsWith("DEMO-008,")) as string;
    expect(outlier).toContain(`,${Math.round(30700 * 1.4)},`);
    const jaya = lines.find((l) => l.startsWith("DEMO-026,")) as string;
    expect(jaya.split(",").slice(-3)).toEqual(["", "", ""]); // no bank, IFSC or PAN on file

    const tally = await exportCsv(payroll, checkId, "tally");
    expect(tally.csv.split("\r\n")[0]).toBe(
      "Employee Name,Employee Code,Department,Attendance Days,LOP Days,Gross,Bank A/c No,IFSC",
    );

    const ciphertexts = sql(
      `select string_agg(x, '|') from (select bank_account_enc x from employee_sensitive where org_id='${ORG}' union all select pan_enc from employee_sensitive where org_id='${ORG}' union all select gross_enc from salary_records where org_id='${ORG}') t where x is not null`,
    ).split("|");
    expect(ciphertexts.length).toBeGreaterThan(50);
    for (const c of ciphertexts) {
      expect(generic.csv).not.toContain(c);
      expect(tally.csv).not.toContain(c);
    }
  }, 60_000);

  test("ESHA's absences count as LOP; day columns use working days", async () => {
    const { csv } = await exportCsv(payroll, checkId, "generic");
    const [, , , , , working, present, paid, lop] = (
      csv.split("\r\n").find((l) => l.startsWith("DEMO-005,")) as string
    ).split(",");
    expect(Number(working)).toBeGreaterThanOrEqual(19);
    expect(Number(lop)).toBe(2);
    expect(Number(paid)).toBe(0);
    expect(Number(present)).toBeGreaterThanOrEqual(0);
  });

  test("re-running creates a new check, keeps history, and the export gate starts closed again", async () => {
    const second = await runCheck(payroll, month);
    expect(second.id).not.toBe(checkId);
    expect(
      Number(
        sql(
          `select count(*) from payroll_checks where org_id='${ORG}' and to_char(period,'YYYY-MM')='${month}'`,
        ),
      ),
    ).toBeGreaterThanOrEqual(2);
    expect((await canExport(payroll, second.id)).blockers).toBe(4);
  }, 60_000);
});

describe("export gate cannot be bypassed", () => {
  test("a browser session cannot write a finished check, edit a check, or fake an export", async () => {
    // A 'done' check (or one with stats or a signature) cannot be inserted directly.
    const done = await payroll.supabase.from("payroll_checks").insert({
      org_id: ORG,
      period: `${month}-01`,
      status: "done",
      created_by: payroll.employeeId,
    });
    expect(done.error?.code).toBe("42501");
    const withStats = await payroll.supabase.from("payroll_checks").insert({
      org_id: ORG,
      period: `${month}-01`,
      status: "running",
      created_by: payroll.employeeId,
      stats: { critical: 0 },
    });
    expect(withStats.error?.code).toBe("42501");

    // A running check can be started, but not marked done or given clean stats.
    const forged = await payroll.supabase
      .from("payroll_checks")
      .insert({
        org_id: ORG,
        period: `${month}-01`,
        status: "running",
        created_by: payroll.employeeId,
      })
      .select("id")
      .single();
    expect(forged.error).toBeNull();
    const forgedId = forged.data!.id;
    const update = await payroll.supabase
      .from("payroll_checks")
      .update({ status: "done", stats: { critical: 0, critical_issues: 0 } })
      .eq("id", forgedId)
      .select("id");
    expect(update.error?.code ?? `updated ${update.data?.length}`).toBe(
      "42501",
    );
    const realStats = await payroll.supabase
      .from("payroll_checks")
      .update({ stats: { critical: 0 } })
      .eq("id", checkId)
      .select("id");
    expect(realStats.error?.code ?? `updated ${realStats.data?.length}`).toBe(
      "42501",
    );
    expect(await canExport(payroll, forgedId)).toMatchObject({
      ok: false,
      verified: false,
    });
    await expect(exportCsv(payroll, forgedId, "generic")).rejects.toMatchObject(
      {
        status: 409,
        message: expect.stringContaining("could not be verified"),
      },
    );
    // Even with status and a real check's signature copied in (superuser), it does not verify.
    sql(
      `update payroll_checks set status='done', signature=(select signature from payroll_checks where id='${checkId}') where id='${forgedId}'`,
    );
    expect((await canExport(payroll, forgedId)).verified).toBe(false);

    // The completion function is server-only.
    const complete = await payroll.supabase.rpc(
      "payroll_complete_check" as never,
      {
        p_user: "x",
        p_check: forgedId,
        p_stats: {},
        p_signature: "x",
      } as never,
    );
    expect(complete.error).not.toBeNull();

    // Flags cannot be added to a finished check, or inserted already resolved.
    const { data: someone } = await payroll.supabase
      .from("payroll_flags")
      .select("employee_id")
      .eq("check_id", checkId)
      .limit(1)
      .single();
    const lateFlag = await payroll.supabase.from("payroll_flags").insert({
      org_id: ORG,
      check_id: checkId,
      employee_id: someone!.employee_id,
      code: "MISSING_BANK",
      severity: "critical",
    });
    expect(lateFlag.error?.code).toBe("42501");

    // Export history is written only by the export itself.
    const fakeExport = await payroll.supabase.from("payroll_exports").insert({
      org_id: ORG,
      check_id: checkId,
      format: "generic",
      row_count: 26,
      created_by: payroll.employeeId,
    });
    expect(fakeExport.error?.code).toBe("42501");
    expect(
      Number(
        sql(`select count(*) from payroll_checks where id='${checkId}' and status='done'`),
      ),
    ).toBe(1);
  });

  test("the ciphertext functions are not callable from a browser session", async () => {
    const history = await payroll.supabase.rpc(
      "payroll_salary_history" as never,
      { p_user: "x", p_period: `${month}-01` } as never,
    );
    expect(history.error).not.toBeNull();
    const rows = await payroll.supabase.rpc(
      "payroll_export_rows" as never,
      { p_user: "x", p_check: checkId, p_format: "generic" } as never,
    );
    expect(rows.error).not.toBeNull();
  });
});
