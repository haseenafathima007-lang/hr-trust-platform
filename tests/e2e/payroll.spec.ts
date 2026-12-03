import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Runs first on fresh seed data (see playwright.config.ts): the ingestion spec adds employees
// without bank details, which would add more MISSING_BANK flags.
test("payroll runs the pre-payroll check, sees 3 critical issues, and export is disabled", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill("payroll@example.com");
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as Pooja Payroll/ }),
  ).toBeVisible();

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Payroll inputs" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Payroll inputs" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Run pre-payroll check" }).click();

  await expect(
    page.getByRole("heading", { name: /^Pre-payroll check: / }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "3 critical issues block export" }),
  ).toBeVisible();

  const critical = page.getByRole("region", { name: /^Critical/ });
  for (const story of [
    "Absent without approved leave",
    "Missing bank details",
    "Bank account shared with another employee",
  ])
    await expect(critical.getByText(story).first()).toBeVisible();
  await expect(critical.getByText("Esha Employee")).toBeVisible();
  await expect(critical.getByText("Jaya Joiner")).toBeVisible();
  await expect(critical.getByText(/Shares a bank account with/)).toHaveCount(2);

  for (const name of ["Generic CSV", "Tally CSV"])
    await expect(page.getByRole("button", { name })).toBeDisabled();
  await expect(
    page.getByText(
      /Export is disabled\. Resolve or override the 3 critical issues first\./,
    ),
  ).toBeVisible();
  // Payroll can't override; only HR can.
  await expect(page.getByRole("button", { name: /^Override/ })).toHaveCount(0);

  // A Fix link goes to the page where the problem is fixed.
  await critical
    .getByRole("link", { name: /Fix Missing bank details for Jaya Joiner/ })
    .click();
  await expect(page).toHaveURL(/\/employees\/[0-9a-f-]+#bank$/);
  await expect(
    page.getByRole("heading", { name: "Jaya Joiner" }),
  ).toBeVisible();
});
