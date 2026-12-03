import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// Route handlers read the session from cookies; hand them a real signed-in client instead.
const current: { client: SupabaseClient | null } = { client: null };
vi.mock("@/lib/db/server", () => ({
  createServerClient: async () => current.client,
}));

import * as checksRoute from "@/app/api/payroll/checks/route";
import * as checkRoute from "@/app/api/payroll/checks/[id]/route";
import * as exportRoute from "@/app/api/payroll/checks/[id]/export/route";
import * as overrideRoute from "@/app/api/payroll/flags/[id]/override/route";
import { runCheck, type PayrollContext } from "@/lib/payroll/service";
import { localClients, resetFixtures, sql } from "./helpers/db";

const org = randomUUID();
const ids = { check: "", flag: "" };
const actors: Record<string, SupabaseClient> = {};
const month = sql(
  `select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`,
);

const endpoints = () =>
  [
    [
      "POST /api/payroll/checks",
      () =>
        checksRoute.POST(
          new Request("http://t", {
            method: "POST",
            body: JSON.stringify({ period: month }),
          }),
        ),
    ],
    ["GET /api/payroll/checks", () => checksRoute.GET()],
    [
      "GET /api/payroll/checks/:id",
      () =>
        checkRoute.GET(new Request("http://t"), {
          params: Promise.resolve({ id: ids.check }),
        }),
    ],
    [
      "GET export generic",
      () =>
        exportRoute.GET(new Request("http://t/x?format=generic"), {
          params: Promise.resolve({ id: ids.check }),
        }),
    ],
    [
      "GET export tally",
      () =>
        exportRoute.GET(new Request("http://t/x?format=tally"), {
          params: Promise.resolve({ id: ids.check }),
        }),
    ],
    [
      "POST override",
      () =>
        overrideRoute.POST(
          new Request("http://t", {
            method: "POST",
            body: JSON.stringify({ reason: "A perfectly long reason here" }),
          }),
          {
            params: Promise.resolve({ id: ids.flag }),
          },
        ),
    ],
  ] as const;

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture payroll access')`,
  );
  const api = localClients();
  for (const role of [
    "employee",
    "manager",
    "payroll",
    "hr",
    "admin",
  ] as const) {
    const u = await api.user(role, org);
    actors[role] = u.client;
    if (role === "payroll") {
      const ctx: PayrollContext = {
        supabase: u.client as PayrollContext["supabase"],
        orgId: org,
        employeeId: u.employee,
        role,
      };
      ids.check = (await runCheck(ctx, month)).id; // fixture users have no bank details → MISSING_BANK flags
    }
  }
  ids.flag = sql(
    `select id from payroll_flags where check_id='${ids.check}' limit 1`,
  );
}, 60_000);

afterAll(() => {
  sql(
    `delete from payroll_flags where org_id='${org}'; delete from payroll_exports where org_id='${org}'; delete from payroll_checks where org_id='${org}';`,
  );
  resetFixtures(org);
});

describe.each(["employee", "manager"])("%s", (role) => {
  test.each(endpoints().map(([name, call]) => [name, call] as const))(
    "gets 403 from %s",
    async (_name, call) => {
      current.client = actors[role] ?? null;
      const response = await call();
      expect(response.status).toBe(403);
      expect(
        ((await response.json()) as { error: { code: string } }).error.code,
      ).toBe("FORBIDDEN");
    },
  );

  test("RLS hides payroll tables and the helper functions refuse", async () => {
    const client = actors[role] as SupabaseClient;
    expect(
      (await client.from("payroll_checks").select("id").eq("org_id", org)).data,
    ).toEqual([]);
    expect(
      (await client.from("payroll_flags").select("id").eq("org_id", org)).data,
    ).toEqual([]);
    expect(
      (await client.rpc("payroll_check_inputs", { p_period: `${month}-01` }))
        .error?.code,
    ).toBe("42501");
    expect(
      (
        await client
          .from("payroll_checks")
          .insert({ org_id: org, period: `${month}-01`, status: "done" })
      ).error?.code,
    ).toBe("42501");
  });
});

test("payroll, hr and admin can read checks; only hr/admin can override", async () => {
  for (const role of ["payroll", "hr", "admin"]) {
    current.client = actors[role] ?? null;
    expect(
      (
        await checkRoute.GET(new Request("http://t"), {
          params: Promise.resolve({ id: ids.check }),
        })
      ).status,
    ).toBe(200);
    // Blocked by the critical MISSING_BANK flags, not by role.
    expect(
      (
        await exportRoute.GET(new Request("http://t/x?format=generic"), {
          params: Promise.resolve({ id: ids.check }),
        })
      ).status,
    ).toBe(409);
  }
  current.client = actors.payroll ?? null;
  const call = () =>
    overrideRoute.POST(
      new Request("http://t", {
        method: "POST",
        body: JSON.stringify({ reason: "A perfectly long reason here" }),
      }),
      {
        params: Promise.resolve({ id: ids.flag }),
      },
    );
  expect((await call()).status).toBe(403);
  current.client = actors.hr ?? null;
  expect((await call()).status).toBe(200);
});
