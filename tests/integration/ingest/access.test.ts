import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// Route handlers read the session from cookies; hand them a real signed-in client instead.
// Authentication, the profile lookup and the role check all run for real.
const current: { client: SupabaseClient | null } = { client: null };
vi.mock("@/lib/db/server", () => ({
  createServerClient: async () => current.client,
}));

import * as importsRoute from "@/app/api/imports/route";
import * as batchRoute from "@/app/api/imports/[batchId]/route";
import * as mappingRoute from "@/app/api/imports/[batchId]/mapping/route";
import * as rowsRoute from "@/app/api/imports/[batchId]/rows/route";
import * as reviewRoute from "@/app/api/review/route";
import * as resolveRoute from "@/app/api/review/[itemId]/resolve/route";
import * as undoRoute from "@/app/api/merges/[mergeId]/undo/route";
import {
  confirmMappingAndProcess,
  createBatch,
  getProposedMapping,
  listReviewItems,
  type IngestContext,
} from "@/lib/ingest/service";
import { localClients, resetFixtures, sql } from "../helpers/db";

const org = randomUUID();
const ids = { batch: "", item: "", merge: "" };
const actors: Record<string, SupabaseClient> = {};

const csv = () => {
  const form = new FormData();
  form.append(
    "files",
    new File(
      ["Name,Mobile,Email\nAsha Rao,9000010001,asha@example.com\n"],
      "staff.csv",
    ),
  );
  return form;
};

const endpoints = () =>
  [
    [
      "POST /api/imports",
      () =>
        importsRoute.POST(
          new Request("http://t/api/imports", { method: "POST", body: csv() }),
        ),
    ],
    [
      "GET /api/imports/:id",
      () =>
        batchRoute.GET(new Request("http://t"), {
          params: Promise.resolve({ batchId: ids.batch }),
        }),
    ],
    [
      "GET mapping",
      () =>
        mappingRoute.GET(new Request("http://t"), {
          params: Promise.resolve({ batchId: ids.batch }),
        }),
    ],
    [
      "PUT mapping",
      () =>
        mappingRoute.PUT(
          new Request("http://t", {
            method: "PUT",
            body: JSON.stringify({ mapping: {} }),
          }),
          {
            params: Promise.resolve({ batchId: ids.batch }),
          },
        ),
    ],
    [
      "GET rows",
      () =>
        rowsRoute.GET(new Request("http://t/rows?status=created"), {
          params: Promise.resolve({ batchId: ids.batch }),
        }),
    ],
    [
      "GET /api/review",
      () => reviewRoute.GET(new Request("http://t/api/review?status=open")),
    ],
    [
      "POST resolve",
      () =>
        resolveRoute.POST(
          new Request("http://t", {
            method: "POST",
            body: JSON.stringify({ resolution: "discarded" }),
          }),
          {
            params: Promise.resolve({ itemId: ids.item }),
          },
        ),
    ],
    [
      "POST undo",
      () =>
        undoRoute.POST(new Request("http://t", { method: "POST" }), {
          params: Promise.resolve({ mergeId: ids.merge }),
        }),
    ],
  ] as const;

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture ingestion access')`,
  );
  const api = localClients();
  const hr = await api.user("hr", org);
  for (const role of ["employee", "manager", "payroll", "hr", "admin"] as const)
    actors[role] =
      role === "hr" ? hr.client : (await api.user(role, org)).client;
  const ctx: IngestContext = {
    supabase: hr.client as IngestContext["supabase"],
    orgId: org,
    employeeId: hr.employee,
  };
  const demo = join(process.cwd(), "tests/fixtures/demo");
  const files = ["head_office_master.xlsx", "store_staff_2024.csv"].map(
    (n) => new File([readFileSync(join(demo, n))], n),
  );
  ids.batch = (await createBatch(ctx, files)).batchId;
  await confirmMappingAndProcess(
    ctx,
    ids.batch,
    (await getProposedMapping(ctx, ids.batch)).mapping,
  );
  ids.item = (await listReviewItems(ctx, { status: "open" }))[0]!.id;
  ids.merge = sql(`select id from merge_log where org_id='${org}' limit 1`);
}, 120_000);

afterAll(() => resetFixtures(org));

describe.each(["employee", "manager", "payroll"])("%s", (role) => {
  test.each(endpoints().map(([name, call]) => [name, call] as const))(
    "gets 403 from %s",
    async (_name, call) => {
      current.client = actors[role] ?? null;
      const response = await call();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: { code: "FORBIDDEN", message: "Access denied" },
      });
    },
  );

  test("RLS also blocks the service layer directly", async () => {
    const client = actors[role] as IngestContext["supabase"];
    const employeeId = sql(
      `select employee_id from profiles where org_id='${org}' and role='${role}'`,
    );
    await expect(
      createBatch({ supabase: client, orgId: org, employeeId }, [
        new File(["a,b,c\n1,2,3\n"], "x.csv"),
      ]),
    ).rejects.toMatchObject({ status: 403 });
    const rpc = await client.rpc("ingest_candidates", {
      p_emails: ["asha@example.com"],
      p_phones: [],
      p_codes: [],
      p_pan_hashes: [],
      p_bank_hashes: [],
      p_dobs: [],
    });
    expect(rpc.error?.code).toBe("42501");
  });
});

test("hr and admin are allowed through the same handlers", async () => {
  for (const role of ["hr", "admin"]) {
    current.client = actors[role] ?? null;
    const response = await batchRoute.GET(new Request("http://t"), {
      params: Promise.resolve({ batchId: ids.batch }),
    });
    expect(response.status).toBe(200);
    const review = await reviewRoute.GET(
      new Request("http://t/api/review?status=open"),
    );
    expect(
      ((await review.json()) as { items: unknown[] }).items.length,
    ).toBeGreaterThan(0);
  }
});

test("unauthenticated callers get 401 and bad input gets 422", async () => {
  current.client = createClient(
    "http://127.0.0.1:55321",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    {
      auth: { persistSession: false },
    },
  );
  expect(
    (await reviewRoute.GET(new Request("http://t/api/review"))).status,
  ).toBe(401);
  current.client = actors.hr ?? null;
  const bad = await batchRoute.GET(new Request("http://t"), {
    params: Promise.resolve({ batchId: "not-a-uuid" }),
  });
  expect(bad.status).toBe(422);
  const form = new FormData();
  form.append("files", new File(["MZ\u0000\u0000binary"], "payload.png"));
  const rejected = await importsRoute.POST(
    new Request("http://t/api/imports", { method: "POST", body: form }),
  );
  expect(rejected.status).toBe(422);
  expect(await rejected.json()).toMatchObject({
    error: {
      code: "VALIDATION_FAILED",
      details: [{ code: "content_mismatch" }],
    },
  });
});
