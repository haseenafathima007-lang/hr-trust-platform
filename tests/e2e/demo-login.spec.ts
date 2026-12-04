import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// E2E runs on the dev server, where every role also has the development Outbox (own messages).
const expected = {
  admin: [
    "Asha Admin",
    "Home|Employees|Imports|Review|Leave|Payroll inputs|Reports|Privacy|Admin|Outbox",
  ],
  hr: [
    "Hari HR",
    "Home|Employees|Imports|Review|Leave|Payroll inputs|Reports|Privacy|Outbox",
  ],
  payroll: [
    "Pooja Payroll",
    "Home|Employees|Leave|Payroll inputs|Reports|Privacy|Outbox",
  ],
  manager: ["Manoj Manager", "Home|Employees|Leave|Reports|Privacy|Outbox"],
  employee: ["Esha Employee", "Home|Leave|Reports|Privacy|Outbox"],
} as const;
for (const [role, [name, links]] of Object.entries(expected)) {
  test(`demo navigation for ${role}`, async ({ page }) => {
    await page.goto("/home");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email").fill(role + "@example.com");
    await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: `Signed in as ${name} (${role})` }),
    ).toBeVisible();
    await expect(page.getByRole("navigation").getByRole("link")).toHaveText(
      links.split("|"),
    );
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
}

test("public health checks the local database", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ status: "ok", db: "ok" });
});
