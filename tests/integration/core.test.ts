import { test, expect } from "vitest";
import { localClients, sql } from "./helpers/db";
import { createAdminClient } from "@/lib/db/admin";
import { writeAudit, verifyChain } from "@/lib/audit";
import { revealSensitive } from "@/lib/crypto";
import { consoleNotifier, getOutbox } from "@/lib/notify/console";
import { randomUUID } from "node:crypto";
import { resetFixtures } from "./helpers/db";
test("log verifier identifies a modified fixture row", async () => {
  const orgId = randomUUID(),
    admin = createAdminClient();
  sql(
    `insert into organizations(id,name) values ('${orgId}','RLS fixture chain')`,
  );
  try {
    const actor = await localClients().user("hr", orgId);
    const ids = [];
    for (let i = 0; i < 5; i++)
      ids.push(
        await writeAudit({
          supabase: admin,
          orgId,
          actorId: actor.employee,
          entity: "fixture",
          entityId: actor.employee,
          action: "update",
          before: null,
          after: { i },
        }),
      );
    expect(
      await verifyChain({ client: admin, orgId, table: "audit_log" }),
    ).toMatchObject({
      ok: true,
      firstBrokenId: null,
    });
    expect(
      (
        await admin
          .from("audit_log")
          .update({ action: "test" })
          .eq("id", ids[2]!)
      ).error?.code,
    ).toBe("42501");
    sql(
      `update audit_log set action='fixture modification' where id=${ids[2]} and org_id='${orgId}'`,
    );
    expect(
      await verifyChain({ client: admin, orgId, table: "audit_log" }),
    ).toMatchObject({
      ok: false,
      firstBrokenId: ids[2],
    });
  } finally {
    resetFixtures(orgId);
  }
});
test("reveal authorizes the verified user, logs denials, and persists notifications", async () => {
  const orgId = randomUUID(),
    admin = createAdminClient(),
    api = localClients();
  sql(
    `insert into organizations(id,name) values ('${orgId}','RLS fixture reveal')`,
  );
  try {
    const hr = await api.user("hr", orgId),
      employee = await api.user("employee", orgId);
    const { encryptField } = await import("@/lib/crypto/fields");
    await admin
      .from("employee_sensitive")
      .insert({
        org_id: orgId,
        employee_id: employee.employee,
        pan_enc: encryptField("DEMO"),
      })
      .throwOnError();
    const args = {
      actorId: hr.employee,
      employeeId: employee.employee,
      orgId,
      field: "pan",
      reason: "Fixture validation",
    };
    for (const col of ["raw", "normalized"]) {
      expect(
        (await hr.client.from("import_rows").select(col)).error?.code,
      ).toBe("42501");
    }
    expect(await revealSensitive({ ...args, supabase: hr.client })).toBe(
      "DEMO",
    );
    await expect(
      revealSensitive({ ...args, supabase: employee.client }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      sql(
        `select string_agg(action::text,',' order by id) from access_log where org_id='${orgId}'`,
      ),
    ).toBe("reveal,denied");
    const { providerRef } = await consoleNotifier.send({
      orgId,
      recipientEmployeeId: employee.employee,
      subject: "Test",
      body: "Fixture",
      channel: "console",
    });
    expect(await getOutbox(orgId)).toContainEqual(
      expect.objectContaining({ provider_ref: providerRef, body: "Fixture" }),
    );
  } finally {
    resetFixtures(orgId);
  }
});
