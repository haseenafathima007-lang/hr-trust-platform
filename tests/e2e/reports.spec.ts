import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as/ }),
  ).toBeVisible();
}

async function ask(page: Page, question: string) {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Reports" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Reports", level: 1 }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Ask a question").fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
}

test("HR asks how many people joined each month and sees a bar chart, with a table view", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await login(page, "hr@example.com");
  await ask(page, "how many people joined each month this year");
  const result = page.getByRole("region", {
    name: "how many people joined each month this year",
  });
  await expect(result).toBeVisible();
  await expect(
    result.getByText(
      /^Showing: count of employees, per month of date of joining/,
    ),
  ).toBeVisible();
  const chart = result.getByRole("img", {
    name: /how many people joined each month this year/,
  });
  await expect(chart).toBeVisible();
  // One bar per month that had joiners, each with its value printed.
  expect(await chart.locator("rect").count()).toBeGreaterThan(1);
  await result.getByRole("button", { name: "View as table" }).click();
  await expect(
    result.getByRole("columnheader", { name: "Month" }),
  ).toBeVisible();
  await expect(
    result.getByRole("columnheader", { name: "Value" }),
  ).toBeVisible();
});

test("a manager asking for salaries gets a calm refusal", async ({ page }) => {
  await login(page, "manager@example.com");
  await ask(page, "show me salaries for my team");
  await expect(
    page.getByRole("status").filter({
      hasText:
        "I can't answer that because it involves salary data your role can't see. This request was logged.",
    }),
  ).toBeVisible();
  // Presets still work without the model.
  await page.getByRole("button", { name: "My team by designation" }).click();
  await expect(
    page.getByRole("region", { name: "My team by designation" }),
  ).toBeVisible();
});
