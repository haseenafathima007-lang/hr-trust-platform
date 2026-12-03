import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ruleMap } from "@/lib/ingest/mapping";
import { normalizeRow } from "@/lib/ingest/normalize";
import { parseSheet } from "@/lib/ingest/parse";
import {
  confirmMappingAndProcess,
  createBatch,
  getBatch,
  getEmployeeHistory,
  getProposedMapping,
  getReviewItem,
  listReviewItems,
  resolveReview,
  undoMerge,
  type IngestContext,
} from "@/lib/ingest/service";
import { localClients, resetFixtures, sql } from "../helpers/db";

const DEMO = join(process.cwd(), "tests/fixtures/demo");
const SHEETS = [
  "head_office_master.xlsx",
  "store_staff_2024.csv",
  "payroll_bank_details.xlsx",
];
const org = randomUUID();
let ctx: IngestContext;
let batchId: string;

const demoFile = (name: string) =>
  new File([readFileSync(join(DEMO, name))], name);

function snapshotOf(employeeId: string) {
  // Read as the database owner so the comparison sees every column, including hidden ones.
  const json = sql(`select json_build_object(
      'employee', (select to_jsonb(e) - 'updated_at' from employees e where e.id='${employeeId}'),
      'sensitive', (select to_jsonb(s) - 'updated_at' from employee_sensitive s where s.employee_id='${employeeId}'),
      'provenance', (select coalesce(jsonb_agg(to_jsonb(f) order by f.field_name),'[]') from field_provenance f where f.employee_id='${employeeId}'))`);
  return JSON.parse(json) as Record<string, unknown>;
}

beforeAll(async () => {
  resetFixtures(org);
  sql(
    `insert into organizations(id,name) values ('${org}','RLS fixture ingestion')`,
  );
  const hr = await localClients().user("hr", org);
  ctx = {
    supabase: hr.client as IngestContext["supabase"],
    orgId: org,
    employeeId: hr.employee,
  };
}, 60_000);

afterAll(() => resetFixtures(org));

describe("demo fixture batch", () => {
  test("upload, propose mapping, confirm and process", async () => {
    ({ batchId } = await createBatch(ctx, SHEETS.map(demoFile)));
    expect((await getBatch(ctx, batchId)).status).toBe("mapping");

    const proposal = await getProposedMapping(ctx, batchId);
    expect(proposal.source).toBe("ai"); // LLM_PROVIDER=mock
    expect(proposal.files).toHaveLength(3);
    for (const f of proposal.files)
      expect(f.sample.length).toBeLessThanOrEqual(3);

    const stats = await confirmMappingAndProcess(
      ctx,
      batchId,
      proposal.mapping,
    );
    console.info("demo batch stats", JSON.stringify(stats));
    expect(stats.rows_read).toBe(135);
    expect(stats.created).toBeGreaterThanOrEqual(98);
    expect(stats.created).toBeLessThanOrEqual(104);
    expect(stats.in_review).toBeGreaterThanOrEqual(4);
    expect(stats.in_review).toBeLessThanOrEqual(8);
    expect(stats.errors).toBe(0);

    const batch = await getBatch(ctx, batchId);
    expect(batch.status).toBe("review");
    expect(
      Number(sql(`select count(*) from employees where org_id='${org}'`)),
    ).toBe(stats.created + 1); // + the HR user
    expect(
      Number(
        sql(
          `select count(*) from merge_log where org_id='${org}' and action='create'`,
        ),
      ),
    ).toBe(stats.created);
    // manager_email resolved to manager_id for head-office staff
    expect(
      Number(
        sql(
          `select count(*) from employees where org_id='${org}' and manager_id is not null`,
        ),
      ),
    ).toBeGreaterThan(30);
  }, 120_000);

  test("no plaintext PAN, Aadhaar or bank account anywhere in import_rows, review_items or merge_log", () => {
    const secrets = new Set<string>();
    for (const name of SHEETS) {
      const sheet = parseSheet(readFileSync(join(DEMO, name)), name);
      const mapping = ruleMap(sheet.headers);
      for (const raw of sheet.rows) {
        const { values } = normalizeRow(raw, mapping);
        for (const field of ["pan", "aadhaar", "bank_account"] as const)
          if (values[field]) secrets.add(values[field] as string);
        for (const [header, field] of Object.entries(mapping))
          if (
            field === "pan" ||
            field === "aadhaar" ||
            field === "bank_account"
          )
            if (raw[header]) secrets.add(raw[header] as string);
      }
    }
    expect(secrets.size).toBeGreaterThan(100);
    const dump = sql(`select concat_ws('|',
        (select coalesce(json_agg(r)::text,'') from import_rows r where org_id='${org}'),
        (select coalesce(json_agg(i)::text,'') from review_items i where org_id='${org}'),
        (select coalesce(json_agg(m)::text,'') from merge_log m where org_id='${org}'))`);
    expect(dump.length).toBeGreaterThan(10_000);
    const leaked = [...secrets].filter((s) => dump.includes(s));
    expect(leaked).toEqual([]);
  });

  test("ignored and unrecognised sensitive columns are not stored in plaintext either", async () => {
    const csv =
      "Name,Mobile,Old PAN Ref,PAN No,Salary Remarks\n" +
      "Leak Probe,9000019999,FAKEQ0099Z,FAKEQ0098Z,45000 per month\n";
    const probe = await createBatch(ctx, [new File([csv], "leak.csv")]);
    const view = await getProposedMapping(ctx, probe.batchId);
    const fileId = view.files[0]!.fileId;
    expect(view.mapping[fileId]).toMatchObject({
      "Old PAN Ref": null,
      "PAN No": "pan",
    });
    // HR ignores the PAN column; the unrecognised column was never mapped.
    await confirmMappingAndProcess(ctx, probe.batchId, {
      [fileId]: { ...view.mapping[fileId], "PAN No": null },
    });
    const dump = sql(`select concat_ws('|',
        (select coalesce(json_agg(r)::text,'') from import_rows r where org_id='${org}' and batch_id='${probe.batchId}'),
        (select coalesce(json_agg(i)::text,'') from review_items i where org_id='${org}'),
        (select coalesce(json_agg(m)::text,'') from merge_log m where org_id='${org}'))`);
    expect(dump).toContain("Leak Probe");
    for (const secret of ["FAKEQ0099Z", "FAKEQ0098Z", "45000"])
      expect(dump).not.toContain(secret);
  }, 60_000);

  test("review queue lists conflicting fields and sources, never values; the item page shows masked values and logs the read", async () => {
    const items = await listReviewItems(ctx, { status: "open", batchId });
    expect(items.length).toBeGreaterThanOrEqual(4);
    const phone = items.find((i) =>
      i.conflicts.some((c) => c.field === "phone"),
    );
    expect(phone?.personName).toBeTruthy();
    expect(phone?.candidateName).toBeTruthy();
    // The list carries no existing or incoming values (PRV-4: reading them must be logged).
    for (const c of items.flatMap((i) => i.conflicts))
      expect(Object.keys(c).sort()).toEqual([
        "existingSource",
        "field",
        "incomingSource",
      ]);
    const bankItem = items.find((i) =>
      i.conflicts.some((c) => c.field === "bank_account"),
    ) as (typeof items)[number];
    const reads = () =>
      Number(
        sql(
          `select count(*) from access_log where org_id='${org}' and subject_employee_id='${bankItem.candidateEmployeeId}' and action='view'`,
        ),
      );
    const before = reads();
    const detail = await getReviewItem(ctx, bankItem.id);
    const bank = detail.rows.find((r) => r.field === "bank_account");
    expect(bank?.existing?.value).toMatch(/^XXXX-XXXX-\d{4}$/);
    expect(bank?.incoming.value).toMatch(/^XXXX-XXXX-\d{4}$/);
    expect(reads()).toBeGreaterThan(before);
  });

  test("link with a field choice, then undo restores the exact previous employee state", async () => {
    const items = await listReviewItems(ctx, { status: "open", batchId });
    const item = items.find((i) =>
      i.conflicts.some((c) => c.field === "phone"),
    ) as (typeof items)[number];
    const detail = await getReviewItem(ctx, item.id);
    expect(detail.rows.find((r) => r.field === "phone")?.conflict).toBe(true);
    const employeeId = item.candidateEmployeeId as string;
    const before = snapshotOf(employeeId);

    const result = await resolveReview(ctx, item.id, {
      resolution: "linked",
      fieldChoices: { phone: "incoming" },
    });
    expect(result.employeeId).toBe(employeeId);
    const linked = snapshotOf(employeeId);
    expect((linked.employee as { phone: string }).phone).not.toBe(
      (before.employee as { phone: string }).phone,
    );

    const history = await getEmployeeHistory(ctx, employeeId);
    const merge = history.entries[0] as (typeof history.entries)[number];
    expect(merge).toMatchObject({ action: "link", undoable: true });
    await undoMerge(ctx, merge.id);
    expect(snapshotOf(employeeId)).toEqual(before);

    // The row is back in review and can't be undone twice.
    expect(
      (await listReviewItems(ctx, { status: "open", batchId })).length,
    ).toBe(items.length);
    await expect(undoMerge(ctx, merge.id)).rejects.toMatchObject({
      status: 409,
    });
  }, 60_000);

  test("an auto-link from a later batch can be undone exactly", async () => {
    const target = sql(
      `select id from employees where org_id='${org}' and employee_code='HO-1045'`,
    );
    const before = snapshotOf(target);
    const csv =
      "Emp Code,Employee Name,Email ID,Address\nHO-1045," +
      sql(`select full_name from employees where id='${target}'`) +
      "," +
      sql(`select email from employees where id='${target}'`) +
      ",12 Demo Street Pune\n";
    const second = await createBatch(ctx, [
      new File([csv], "address_update.csv"),
    ]);
    const proposal = await getProposedMapping(ctx, second.batchId);
    const stats = await confirmMappingAndProcess(
      ctx,
      second.batchId,
      proposal.mapping,
    );
    expect(stats).toMatchObject({
      rows_read: 1,
      created: 0,
      auto_linked: 1,
      in_review: 0,
    });
    expect(sql(`select address from employees where id='${target}'`)).toBe(
      "12 Demo Street Pune",
    );

    const history = await getEmployeeHistory(ctx, target);
    expect(history.entries[0]).toMatchObject({
      action: "auto_link",
      undoable: true,
    });
    await undoMerge(ctx, history.entries[0]!.id);
    expect(snapshotOf(target)).toEqual(before);
  }, 60_000);

  test("resolve as new person and discard close items and complete the batch", async () => {
    let items = await listReviewItems(ctx, { status: "open", batchId });
    const created = await resolveReview(ctx, items[0]!.id, {
      resolution: "created",
    });
    expect(created.employeeId).toBeTruthy();
    items = await listReviewItems(ctx, { status: "open", batchId });
    for (const item of items)
      await resolveReview(ctx, item.id, { resolution: "discarded" });
    const batch = await getBatch(ctx, batchId);
    expect(batch.status).toBe("completed");
    expect(batch.stats?.discarded).toBeGreaterThan(0);
    await expect(
      resolveReview(ctx, items[0]!.id, { resolution: "discarded" }),
    ).rejects.toMatchObject({ status: 409 });
  }, 60_000);
});
