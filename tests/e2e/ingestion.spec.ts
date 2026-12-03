import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const DEMO = join(process.cwd(), "tests/fixtures/demo");
const SHEETS = [
  "head_office_master.xlsx",
  "store_staff_2024.csv",
  "payroll_bank_details.xlsx",
];

test("HR uploads the demo sheets, confirms mapping, sees the summary and resolves a review item", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await page.goto("/login");
  await page.getByLabel("Email").fill("hr@example.com");
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as Hari HR/ }),
  ).toBeVisible();

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Imports" })
    .click();
  await expect(page.getByRole("heading", { name: "Imports" })).toBeVisible();
  await page.getByRole("link", { name: "New import" }).click();
  await expect(page.getByRole("heading", { name: "New import" })).toBeVisible();
  // Let the client component hydrate (the dev server compiles it on first request).
  await page.waitForLoadState("networkidle");

  // Client-side validation rejects a bad file before anything is sent.
  await page
    .getByLabel("Choose files")
    .setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Only .xlsx, .csv, .pdf, .png and .jpg" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove notes.txt" }).click();

  await page
    .getByLabel("Choose files")
    .setInputFiles(SHEETS.map((f) => join(DEMO, f)));
  await expect(
    page.getByRole("heading", { name: "Selected files (3)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Upload and continue" }).click();

  await expect(
    page.getByRole("heading", { name: "Check column mapping" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Suggested by AI")).toHaveCount(3);
  // Masked samples only: PAN shapes appear, real PAN values never do.
  await expect(page.getByText(/AAAAA9999A/).first()).toBeVisible();
  await expect(page.getByText(/FAKEP\d{4}Z/)).toHaveCount(0);
  await expect(page.getByLabel("Bank Name")).toHaveValue("");
  await expect(page.getByLabel("Bank A/c No")).toHaveValue("bank_account");
  await page.getByRole("button", { name: "Confirm and import" }).click();

  await expect(
    page.getByRole("heading", { name: "Import summary" }),
  ).toBeVisible({ timeout: 120_000 });
  for (const label of [
    "Rows read",
    "Employees created",
    "Auto-linked",
    "Sent to review",
    "Discarded",
    "Errors",
  ])
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  await expect(
    page
      .getByText("Rows read", { exact: true })
      .locator("xpath=following-sibling::dd"),
  ).toHaveText("135");
  await expect(page.getByText(/Time taken:/)).toBeVisible();

  await page
    .getByRole("link", { name: "View review items for this import" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review queue" }),
  ).toBeVisible();
  const items = page.getByRole("main").getByRole("listitem");
  const before = await items.count();
  expect(before).toBeGreaterThanOrEqual(4);

  // Open a phone-conflict item and link it, keeping the incoming phone.
  await items
    .filter({ hasText: "store_staff_2024.csv" })
    .first()
    .getByRole("link")
    .click();
  await expect(page.getByRole("table")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const phoneRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: /Phone/ }) });
  await expect(phoneRow.getByText("Conflict")).toBeVisible();
  await phoneRow.getByRole("radio").nth(1).check();
  await page.getByRole("button", { name: "Link and save choices" }).click();

  await expect(
    page.getByRole("heading", { name: "Review queue" }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(
    before - 1,
  );
});
