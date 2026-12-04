import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Seeded demo people (scripts/seed.ts): Esha reports to Manoj; Pooja (payroll) does not.
const ESHA = "10000000-0000-4000-8000-000000000005";
const POOJA = "10000000-0000-4000-8000-000000000003";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as/ }),
  ).toBeVisible();
}

test("Manoj is blocked from salaries and other teams; Esha sees the blocked attempt on /privacy", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const manoj = await browser.newPage();
  await login(manoj, "manager@example.com");

  // Esha's salary: managers have no salary rights, even for their own reports (API called directly).
  const reveal = await manoj.request.post(`/api/employees/${ESHA}/reveal`, {
    data: { field: "gross", reason: "Checking what my team earns" },
  });
  expect(reveal.status()).toBe(403);
  // Her profile shows him that salary exists, never its value.
  await manoj.goto(`/employees/${ESHA}`);
  await expect(
    manoj.getByRole("heading", { name: "Esha Employee" }),
  ).toBeVisible();
  await expect(manoj.getByText("Not available to your role")).toBeVisible();
  // Someone outside his team is simply not found.
  const other = await manoj.goto(`/employees/${POOJA}`);
  expect(other?.status()).toBe(404);
  await manoj.close();

  const esha = await browser.newPage();
  await login(esha, "employee@example.com");
  await esha
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Privacy" })
    .click();
  await expect(
    esha.getByRole("heading", { name: "Who viewed my data" }),
  ).toBeVisible();
  await expect(
    esha
      .getByRole("status")
      .filter({ hasText: /In the last 30 days: .*blocked attempt/ }),
  ).toBeVisible();

  await esha.getByRole("link", { name: "Denied" }).click();
  await expect(esha).toHaveURL(/\/privacy\?filter=denied/);
  const blocked = esha
    .getByRole("listitem")
    .filter({ hasText: "Salary" })
    .first();
  await expect(blocked).toContainText("Blocked");
  await expect(blocked).toContainText("Manoj Manager (Manager)");
  await expect(blocked).toContainText(
    "Reveal not permitted for the manager role",
  );
  // The notice lists purposes, retention and who can see each category.
  await expect(
    esha.getByRole("heading", { name: "Your data", exact: true }),
  ).toBeVisible();
  await expect(
    esha.getByText("Removed 1 year after you leave.").first(),
  ).toBeVisible();
  await esha.close();
});
