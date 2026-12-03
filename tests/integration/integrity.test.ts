import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const current: { client: SupabaseClient | null } = { client: null };
vi.mock("@/lib/db/server", () => ({
  createServerClient: async () => current.client,
}));

import * as integrityRoute from "@/app/api/admin/log-integrity/route";
import { verifyChain } from "@/lib/audit";
import { canonicalJson, type CanonicalValue } from "@/lib/audit/chain";
import { createAdminClient } from "@/lib/db/admin";
import { localClients, resetFixtures, sql, type Role } from "./helpers/db";

const org = randomUUID();
type Actor = Awaited<ReturnType<ReturnType<typeof localClients>["user"]>>;
const actors = {} as Record<Role, Actor>;
const admin = createAdminClient();
const sqlFirstBroken = (table: string) =>
  sql(`select coalesce(first_broken_log('${org}','${table}')::text,'none')`);
/** Dollar-quoted SQL literal; the tag cannot appear in our test strings. */
const lit = (s: string) => `$q$${s}$q$`;

const TRICKY: CanonicalValue[] = [
  "plain",
  'quote " backslash \\ slash /',
  "newline\nTab\tcarriage\rformfeed\fbackspace\b",
  "control \u0001 \u001f del \u007f",
  "Unicode: नमस्ते, café, 日本, emoji 🙂",
  "",
  0,
  -42,
  1234567890,
  true,
  false,
  null,
  [1, "two", [3], { b: 1, a: 2 }],
  { z: 1, aa: 2, b: { yy: null, x: [] }, é: "accent", ab: "same length" },
];

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture integrity')`,
  );
  const api = localClients();
  for (const role of ["employee", "hr", "admin"] as const)
    actors[role] = await api.user(role, org);
}, 60_000);

afterAll(() => resetFixtures(org));

describe("TypeScript canonical JSON matches PostgreSQL jsonb text", () => {
  test.each(TRICKY.map((v) => [JSON.stringify(v), v] as const))(
    "%s",
    (json, value) => {
      expect(canonicalJson(value)).toBe(
        sql(`select (${lit(json)}::jsonb)::text`),
      );
    },
  );
});

describe("log integrity (PRV-6)", () => {
  test("rows written by the SQL writers verify in TypeScript, and the TS and SQL verifiers agree", async () => {
    const actor = actors.hr.employee;
    const subject = actors.employee.employee;
    for (const [i, v] of TRICKY.entries()) {
      const json = JSON.stringify({ step: i, value: v });
      sql(
        `select append_audit('${org}','${actor}','fixture','${subject}',${lit(`edit "${i}"`)},null,${lit(json)}::jsonb);`,
      );
    }
    // Numbers whose text form JavaScript would change (1.50, 1e3) survive because before/after are read as text.
    sql(
      `select append_audit('${org}',null,'fixture',null,'numbers','{"a": 1.50, "b": 1e3, "c": 0.1}'::jsonb,null);`,
    );
    for (const [i, v] of TRICKY.entries())
      if (typeof v === "string")
        sql(
          `select append_access('${org}','${actor}','${subject}','pan','reveal',${lit(`${v} #${i}`)});`,
        );
    sql(`select append_access('${org}',null,null,'gross','denied',null);`);

    const audit = await verifyChain({
      client: admin,
      orgId: org,
      table: "audit_log",
    });
    const access = await verifyChain({
      client: admin,
      orgId: org,
      table: "access_log",
    });
    expect(audit).toEqual({
      ok: true,
      firstBrokenId: null,
      entries: Number(
        sql(`select count(*) from audit_log where org_id='${org}'`),
      ),
    });
    expect(access).toMatchObject({ ok: true, firstBrokenId: null });
    expect(access.entries).toBeGreaterThan(5);
    expect(sqlFirstBroken("audit_log")).toBe("none");
    expect(sqlFirstBroken("access_log")).toBe("none");
  });

  test("tampering with one access_log row breaks the chain at exactly that id", async () => {
    const ids = sql(
      `select id from access_log where org_id='${org}' order by id`,
    ).split("\n");
    const target = ids[2] as string;
    // Superuser edit: the app roles have no UPDATE on the log at all.
    sql(
      `update access_log set reason='nothing to see here' where id=${target}`,
    );
    const result = await verifyChain({
      client: admin,
      orgId: org,
      table: "access_log",
    });
    expect(result).toMatchObject({ ok: false, firstBrokenId: Number(target) });
    expect(sqlFirstBroken("access_log")).toBe(target);
    // The audit log is unaffected.
    expect(
      (await verifyChain({ client: admin, orgId: org, table: "audit_log" })).ok,
    ).toBe(true);
  });

  test("GET /api/admin/log-integrity: admin only, with the admin's own session", async () => {
    current.client = actors.admin.client;
    const res = await integrityRoute.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as {
      auditLog: { ok: boolean };
      accessLog: { ok: boolean; firstBrokenId: number };
      checkedAt: string;
    };
    expect(body.auditLog.ok).toBe(true);
    expect(body.accessLog).toMatchObject({
      ok: false,
      firstBrokenId: Number(
        sql(
          `select id from access_log where org_id='${org}' order by id offset 2 limit 1`,
        ),
      ),
    });
    expect(Date.parse(body.checkedAt)).not.toBeNaN();
    for (const role of ["hr", "employee"] as const) {
      current.client = actors[role].client;
      expect((await integrityRoute.GET()).status).toBe(403);
    }
  });
});
