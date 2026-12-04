import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { performAction } from "@/lib/actions/handlers";
import {
  consumeToken,
  issueToken,
  revokeTokensFor,
  verifyToken,
} from "@/lib/actions/tokens";
import { revealSensitive } from "@/lib/crypto";
import {
  decryptField,
  encryptField,
  hashForDuplicate,
  last4,
} from "@/lib/crypto/fields";
import {
  createChangeRequest,
  decideChangeRequest,
  getProfile,
  listChangeRequests,
  updateEmployee,
  type EmployeeContext,
} from "@/lib/employees/service";
import { runFreshness } from "@/jobs/freshness";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
const ctxOf = (role: Role): EmployeeContext => ({
  supabase: actors[role].client as EmployeeContext["supabase"],
  orgId: org,
  employeeId: actors[role].employee,
  role,
});
const count = (q: string) => Number(sql(q));

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture profiles')`,
  );
  const api = localClients();
  for (const role of ["employee", "manager", "hr", "payroll", "admin"] as const)
    actors[role] = await api.user(role, org);
  const e = actors.employee.employee;
  // The employee reports to the manager; the manager's own record stays outside their view.
  sql(`update employees set manager_id='${actors.manager.employee}', phone='+919000012345', email='esha.fixture@example.com' where id='${e}';
    insert into employee_sensitive(employee_id,org_id,pan_enc,pan_last4,pan_hash,bank_account_enc,bank_account_last4,bank_account_hash,ifsc)
    values ('${e}','${org}','${encryptField("FAKEP0001Z")}','001Z','x','${encryptField("000099990001")}','0001','${hashForDuplicate("000099990001")}','DEMO0000101');
    insert into field_provenance(org_id,employee_id,field_name,source,confidence,verified_at)
    values ('${org}','${e}','bank_account','hr_edit','high',now() - interval '400 days'),
           ('${org}','${e}','phone','hr_edit','high',now() - interval '10 days');`);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("reveal (PRV-2)", () => {
  const reason = "Payroll bank file check";
  test("payroll can reveal and the reveal is logged", async () => {
    const value = await revealSensitive({
      supabase: actors.payroll.client as EmployeeContext["supabase"],
      actorId: actors.payroll.employee,
      orgId: org,
      employeeId: actors.employee.employee,
      field: "bank_account",
      reason,
    });
    expect(value).toBe("000099990001");
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.payroll.employee}' and action='reveal' and field_name='bank_account' and reason='${reason}'`,
      ),
    ).toBe(1);
  });

  test("a manager is denied and the attempt is logged as denied", async () => {
    await expect(
      revealSensitive({
        supabase: actors.manager.client as EmployeeContext["supabase"],
        actorId: actors.manager.employee,
        orgId: org,
        employeeId: actors.employee.employee,
        field: "pan",
        reason: "Curious about this value",
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.manager.employee}' and action='denied' and field_name='pan'`,
      ),
    ).toBe(1);
  });
});

describe("profiles", () => {
  test("HR viewing a profile writes exactly one '*masked*' view; masked values only", async () => {
    const before = count(
      `select count(*) from access_log where org_id='${org}' and actor_id='${actors.hr.employee}' and field_name='*masked*'`,
    );
    const profile = await getProfile(ctxOf("hr"), actors.employee.employee);
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.hr.employee}' and field_name='*masked*' and action='view'`,
      ),
    ).toBe(before + 1);
    const fields = profile.sections.flatMap((s) => s.fields);
    expect(fields.find((f) => f.field === "bank_account")).toMatchObject({
      value: "XXXX-XXXX-0001",
      masked: true,
      revealable: true,
    });
    expect(fields.find((f) => f.field === "pan")?.value).toBe("XXXX-XXXX-001Z");
    expect(JSON.stringify(profile)).not.toContain("000099990001");
    expect(fields.find((f) => f.field === "bank_account")?.freshness).toBe(0);
  });

  test("viewing your own profile writes no access row and offers change requests, not reveal", async () => {
    const before = count(
      `select count(*) from access_log where org_id='${org}' and actor_id='${actors.employee.employee}'`,
    );
    const profile = await getProfile(
      ctxOf("employee"),
      actors.employee.employee,
    );
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.employee.employee}'`,
      ),
    ).toBe(before);
    const bank = profile.sections
      .flatMap((s) => s.fields)
      .find((f) => f.field === "bank_account");
    expect(bank).toMatchObject({ revealable: false, changeRequestable: true });
  });

  test("a manager sees a report without identity fields, the view is logged, and gets 404 for anyone else", async () => {
    const views = () =>
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.manager.employee}' and subject_employee_id='${actors.employee.employee}' and field_name='profile' and action='view'`,
      );
    const before = views();
    const profile = await getProfile(
      ctxOf("manager"),
      actors.employee.employee,
    );
    expect(views()).toBe(before + 1);
    expect(profile.sections.map((s) => s.title)).toEqual([
      "Work",
      "Contact",
      "Salary",
    ]);
    // Salary exists but has no value for a manager; "Try to view" is refused and logged.
    expect(
      profile.sections.find((s) => s.title === "Salary")?.fields[0],
    ).toMatchObject({
      value: "Not available to your role",
      revealable: false,
      attemptable: true,
    });
    expect(JSON.stringify(profile)).not.toMatch(/XXXX-XXXX/);
    await expect(
      getProfile(ctxOf("manager"), actors.payroll.employee),
    ).rejects.toMatchObject({ status: 404 });
  });

  test("update_own_profile accepts contact fields and rejects anything else", async () => {
    const client = actors.employee.client;
    const bad = await client.rpc("update_own_profile", {
      changes: { designation: "CEO" },
    });
    expect(bad.error?.code).toBe("22023");
    const mixed = await client.rpc("update_own_profile", {
      changes: { phone: "+919000019999", manager_id: actors.employee.employee },
    });
    expect(mixed.error?.code).toBe("22023");
    expect(
      sql(`select phone from employees where id='${actors.employee.employee}'`),
    ).toBe("+919000012345");

    await updateEmployee(ctxOf("employee"), actors.employee.employee, {
      phone: "90000 19999",
    });
    expect(
      sql(`select phone from employees where id='${actors.employee.employee}'`),
    ).toBe("+919000019999");
    expect(
      sql(
        `select source||'/'||confidence from field_provenance where employee_id='${actors.employee.employee}' and field_name='phone'`,
      ),
    ).toBe("self_service/high");
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and action='self_update' and actor_id='${actors.employee.employee}'`,
      ),
    ).toBe(1);
    await expect(
      updateEmployee(ctxOf("employee"), actors.employee.employee, {
        designation: "CEO",
      }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      updateEmployee(ctxOf("employee"), actors.manager.employee, {
        phone: "9000011111",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  test("HR edits any non-sensitive field and provenance records hr_edit", async () => {
    await updateEmployee(ctxOf("hr"), actors.employee.employee, {
      designation: "Senior Associate",
    });
    expect(
      sql(
        `select designation from employees where id='${actors.employee.employee}'`,
      ),
    ).toBe("Senior Associate");
    expect(
      sql(
        `select source from field_provenance where employee_id='${actors.employee.employee}' and field_name='designation'`,
      ),
    ).toBe("hr_edit");
    const direct = await actors.employee.client.rpc("hr_update_employee", {
      p_employee: actors.employee.employee,
      p_changes: { designation: "CEO" },
    });
    expect(direct.error?.code).toBe("42501");
  });
});

describe("change requests (FRS-5)", () => {
  test("approve writes the encrypted value, last4 and hash; the employee is notified", async () => {
    const created = await createChangeRequest(
      ctxOf("employee"),
      actors.employee.employee,
      { field: "bank_account", newValue: "0000 7777 0042" },
    );
    expect(
      sql(
        `select coalesce(new_value_enc,'') like '%0000777700%' from change_requests where id='${created.id}'`,
      ),
    ).toBe("f");
    expect(
      count(
        `select count(*) from notifications where org_id='${org}' and recipient_employee_id='${actors.hr.employee}'`,
      ),
    ).toBeGreaterThan(0);
    // Unchanged until HR decides.
    expect(
      sql(
        `select bank_account_last4 from employee_sensitive where employee_id='${actors.employee.employee}'`,
      ),
    ).toBe("0001");
    await expect(
      createChangeRequest(ctxOf("employee"), actors.employee.employee, {
        field: "bank_account",
        newValue: "000077770043",
      }),
    ).rejects.toMatchObject({ status: 409 });

    const pending = await listChangeRequests(ctxOf("hr"));
    expect(pending).toEqual([
      expect.objectContaining({
        id: created.id,
        current: "XXXX-XXXX-0001",
        requested: "XXXX-XXXX-0042",
      }),
    ]);
    await expect(
      decideChangeRequest(ctxOf("employee"), created.id, {
        decision: "approved",
      }),
    ).rejects.toMatchObject({ status: 403 });
    await decideChangeRequest(ctxOf("hr"), created.id, {
      decision: "approved",
    });

    const [enc, l4, hash] = sql(
      `select bank_account_enc||'|'||bank_account_last4||'|'||bank_account_hash from employee_sensitive where employee_id='${actors.employee.employee}'`,
    ).split("|");
    expect(decryptField(enc as string)).toBe("000077770042");
    expect(l4).toBe(last4("000077770042"));
    expect(hash).toBe(hashForDuplicate("000077770042"));
    expect(
      sql(
        `select source from field_provenance where employee_id='${actors.employee.employee}' and field_name='bank_account'`,
      ),
    ).toBe("self_service");
    expect(
      count(
        `select count(*) from notifications where recipient_employee_id='${actors.employee.employee}' and subject like '%approved%'`,
      ),
    ).toBe(1);
    await expect(
      decideChangeRequest(ctxOf("hr"), created.id, { decision: "rejected" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  test("a forged request (made by calling the database directly) is rejected at approval, never applied", async () => {
    const before = sql(
      `select bank_account_enc||bank_account_last4 from employee_sensitive where employee_id='${actors.employee.employee}'`,
    );
    const forged = await actors.employee.client.rpc("create_change_request", {
      p_employee: actors.employee.employee,
      p_field: "pan",
      p_enc: "not-real-ciphertext",
      p_last4: "999Z",
      p_hash: "0".repeat(64),
      p_plain: null,
      p_via: "self_service",
    });
    expect(forged.error).toBeNull();
    await expect(
      decideChangeRequest(ctxOf("hr"), forged.data as string, {
        decision: "approved",
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(
      sql(`select status from change_requests where id='${forged.data}'`),
    ).toBe("rejected");
    expect(
      sql(
        `select pan_last4 from employee_sensitive where employee_id='${actors.employee.employee}'`,
      ),
    ).toBe("001Z");
    expect(
      sql(
        `select bank_account_enc||bank_account_last4 from employee_sensitive where employee_id='${actors.employee.employee}'`,
      ),
    ).toBe(before);
    // The integrity check decrypts, so it is logged.
    expect(
      count(
        `select count(*) from access_log where org_id='${org}' and actor_id='${actors.hr.employee}' and field_name='pan' and reason='change request integrity check'`,
      ),
    ).toBe(1);

    // Real ciphertext with a lying last4 or hash is caught too.
    const { encryptField: enc } = await import("@/lib/crypto/fields");
    const mismatched = await actors.employee.client.rpc(
      "create_change_request",
      {
        p_employee: actors.employee.employee,
        p_field: "pan",
        p_enc: enc("FAKEP0002Z"),
        p_last4: "001Z",
        p_hash: "0".repeat(64),
        p_plain: null,
        p_via: "self_service",
      },
    );
    await expect(
      decideChangeRequest(ctxOf("hr"), mismatched.data as string, {
        decision: "approved",
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(
      sql(`select status from change_requests where id='${mismatched.data}'`),
    ).toBe("rejected");
  });

  test("invalid values are rejected before anything is stored", async () => {
    await expect(
      createChangeRequest(ctxOf("employee"), actors.employee.employee, {
        field: "pan",
        newValue: "NOTAPAN",
      }),
    ).rejects.toMatchObject({ status: 422 });
  });
});

describe("action tokens", () => {
  const issue = () =>
    issueToken({
      orgId: org,
      purpose: "nudge",
      subjectId: randomUUID(),
      recipientEmployeeId: actors.employee.employee,
    });

  test("only the hash is stored and the url carries the token", async () => {
    const { id, url } = await issue();
    const token = url.split("/a/")[1] as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(
      count(
        `select count(*) from action_tokens where token_hash like '%${token}%'`,
      ),
    ).toBe(0);
    expect(await verifyToken(token)).toMatchObject({ ok: true, token: { id } });
    expect(await verifyToken(`${token.slice(0, -1)}A`)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  test("two concurrent consumes: exactly one succeeds", async () => {
    const { id } = await issue();
    const results = await Promise.all([consumeToken(id), consumeToken(id)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  test("expired, used and revoked tokens are rejected with a typed reason", async () => {
    const expired = await issue();
    sql(
      `update action_tokens set expires_at = now() - interval '1 minute' where id='${expired.id}'`,
    );
    const token = expired.url.split("/a/")[1] as string;
    expect(await verifyToken(token)).toEqual({ ok: false, reason: "expired" });
    expect(await performAction(token, { choice: "confirm" })).toMatchObject({
      ok: false,
      code: "EXPIRED",
    });
    expect(await consumeToken(expired.id)).toBe(false);

    const revoked = await issue();
    const subject = sql(
      `select subject_id from action_tokens where id='${revoked.id}'`,
    );
    expect(await revokeTokensFor(subject, "nudge")).toBe(1);
    expect(await verifyToken(revoked.url.split("/a/")[1] as string)).toEqual({
      ok: false,
      reason: "revoked",
    });
  });
});

describe("nudges (FRS-3, FRS-4)", () => {
  test("the job nudges the stalest critical field; confirming via the link refreshes it once", async () => {
    sql(`delete from nudges where org_id='${org}'`);
    const summary = await runFreshness({ orgId: org });
    expect(summary.nudged).toBeGreaterThanOrEqual(1);
    // The bank account was just re-verified by the approved change request, so the never-verified
    // IFSC is now the stalest payroll-critical field (IFSC is not secret, so it is shown in full).
    const nudge = sql(
      `select field_name from nudges where org_id='${org}' and employee_id='${actors.employee.employee}'`,
    );
    expect(nudge).toBe("ifsc");
    const body = sql(
      `select body from notifications where org_id='${org}' and recipient_employee_id='${actors.employee.employee}' and subject like 'Is your%' order by sent_at desc limit 1`,
    );
    expect(body).toMatch(
      /^Hi Fixture, is your IFSC still DEMO0000101\? Tap to confirm or update: http.*\/a\/[A-Za-z0-9_-]{43}$/,
    );
    const token = body.split("/a/")[1] as string;

    // Cooldown: a second run inside 7 days sends nothing to the same employee.
    expect(
      (
        await runFreshness({
          orgId: org,
          employeeIds: [actors.employee.employee],
        })
      ).nudged,
    ).toBe(0);

    const before =
      sql(
        `select coalesce(verified_at, 'epoch') from field_provenance where employee_id='${actors.employee.employee}' and field_name='ifsc'`,
      ) || "epoch";
    const results = await Promise.all([
      performAction(token, { choice: "confirm" }),
      performAction(token, { choice: "confirm" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: "USED" });
    const after = sql(
      `select verified_at > '${before}'::timestamptz and source = 'nudge' from field_provenance where employee_id='${actors.employee.employee}' and field_name='ifsc'`,
    );
    expect(after).toBe("t");
    expect(
      sql(
        `select status from nudges where org_id='${org}' and employee_id='${actors.employee.employee}'`,
      ),
    ).toBe("confirmed");
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and action='nudge_confirmed' and actor_id='${actors.employee.employee}'`,
      ),
    ).toBe(1);
  }, 60_000);

  test("updating a sensitive field from a nudge creates a change request instead", async () => {
    sql(
      `update field_provenance set verified_at = now() - interval '900 days' where employee_id='${actors.employee.employee}' and field_name='bank_account'`,
    );
    expect(
      sql(
        `select count(*) from nudges where org_id='${org}' and status='sent'`,
      ),
    ).toBe("0");
    const summary = await runFreshness({
      orgId: org,
      employeeIds: [actors.employee.employee],
      force: { actorId: actors.hr.employee },
    });
    expect(summary.nudged).toBe(1);
    expect(
      count(
        `select count(*) from audit_log where org_id='${org}' and action='nudge_forced'`,
      ),
    ).toBe(1);
    const body = sql(
      `select body from notifications where org_id='${org}' and recipient_employee_id='${actors.employee.employee}' and subject like 'Is your%' order by sent_at desc limit 1`,
    );
    const token = body.split("/a/")[1] as string;
    expect(
      await performAction(token, { choice: "update", newValue: "12" }),
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" });
    expect(
      await performAction(token, {
        choice: "update",
        newValue: "000055550007",
      }),
    ).toEqual({ ok: true, outcome: "requested" });
    expect(
      sql(
        `select requested_via||'/'||new_value_last4 from change_requests where employee_id='${actors.employee.employee}' and status='pending'`,
      ),
    ).toBe("nudge/0007");
    expect(
      sql(
        `select bank_account_last4 from employee_sensitive where employee_id='${actors.employee.employee}'`,
      ),
    ).toBe("0042");
  }, 60_000);
});

describe("cron route", () => {
  test("rejects a missing or wrong secret", async () => {
    const { POST } = await import("@/app/api/cron/freshness/route");
    expect(
      (
        await POST(
          new Request("http://t/api/cron/freshness", { method: "POST" }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await POST(
          new Request("http://t", {
            method: "POST",
            headers: { authorization: "Bearer nope" },
          }),
        )
      ).status,
    ).toBe(401);
  });
});
