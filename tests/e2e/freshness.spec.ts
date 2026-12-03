import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Seeded "Esha Employee" (scripts/seed.ts, index 4).
const ESHA = "10000000-0000-4000-8000-000000000005";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as/ }),
  ).toBeVisible();
}

async function recordScore(page: Page) {
  const text = await page.getByText(/Record freshness:/).innerText();
  return Number(/·\s*(\d+)/.exec(text)?.[1]);
}

test("an employee confirms a nudge from a logged-out link and their record score rises", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await login(page, "hr@example.com");

  await page.goto(`/employees/${ESHA}`);
  await expect(
    page.getByRole("heading", { name: "Esha Employee" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  const before = await recordScore(page);
  expect(before).toBeLessThan(100);

  await page.getByRole("button", { name: "Send a nudge now" }).click();
  await expect(
    page.getByText("Nudge sent if any field was stale."),
  ).toBeVisible();

  await page.goto("/dev/outbox");
  const message = page.locator(`li[data-recipient="${ESHA}"]`).first();
  await expect(message).toContainText("Hi Esha, is your");
  const href = await message
    .getByRole("link", { name: "Open link" })
    .getAttribute("href");
  expect(href).toMatch(/\/a\/[A-Za-z0-9_-]{43}$/);
  const path = new URL(href!).pathname;

  // Logged out: a fresh browser context with no cookies.
  const anon = await browser.newContext();
  const link = await anon.newPage();
  const response = await link.goto(path);
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(link.getByRole("heading", { name: "Hi Esha" })).toBeVisible();
  await expect(link.getByText(/Is your .+ still/)).toBeVisible();
  await link.waitForLoadState("networkidle");
  await link.getByRole("button", { name: "Yes, still correct" }).click();
  await expect(link.getByRole("status")).toContainText("is confirmed");

  await link.goto(path);
  await expect(
    link.getByRole("heading", { name: "This link has already been used" }),
  ).toBeVisible();
  await anon.close();

  await page.goto(`/employees/${ESHA}`);
  await expect.poll(() => recordScore(page)).toBeGreaterThan(before);
});

test("the employee sees masked identifiers and a change-request button, never a reveal button", async ({
  page,
}) => {
  await login(page, "employee@example.com");
  await page.getByRole("link", { name: "My profile" }).click();
  await expect(
    page.getByRole("heading", { name: "Esha Employee" }),
  ).toBeVisible();
  await expect(page.getByText(/^XXXX-XXXX-\d{4}$/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Reveal/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Request change to Bank account" }),
  ).toBeVisible();
});
