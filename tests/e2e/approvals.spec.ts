import { existsSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Seeded data (scripts/seed.ts): Esha (index 4) and "Nimbus Demo 006" (index 5) both report to Manoj.
const DELEGATE_ID = "10000000-0000-4000-8000-000000000006";
const DELEGATE_NAME = "Nimbus Demo 006";

async function signIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: /Signed in as/ }),
  ).toBeVisible();
  return page;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** A Monday a random number of weeks ahead, so reruns on the same database don't overlap. */
function futureMonday() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7 * (3 + Math.floor(Math.random() * 30)));
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d;
}

test("a delegate approves Esha's 2-day casual leave from a logged-out link", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const monday = futureMonday();
  const start = iso(monday);
  const end = iso(new Date(monday.getTime() + 86_400_000));

  // Manoj delegates his approvals to a teammate.
  const manoj = await signIn(browser, "manager@example.com");
  await manoj.goto("/leave/delegations");
  await manoj.waitForLoadState("networkidle");
  await manoj.getByLabel("Delegate").selectOption({ label: DELEGATE_NAME });
  await manoj.getByLabel("From", { exact: true }).fill(iso(new Date()));
  await manoj
    .getByLabel("To", { exact: true })
    .fill(iso(new Date(Date.now() + 60 * 86_400_000)));
  await manoj.getByRole("button", { name: "Set delegate" }).click();
  await expect(
    manoj.getByRole("status").filter({ hasText: "Saved" }),
  ).toBeVisible();
  await expect(manoj.getByText(DELEGATE_NAME).last()).toBeVisible();

  // Esha asks for two days of casual leave: more than the 1-day auto-approve rule allows.
  const esha = await signIn(browser, "employee@example.com");
  await esha.goto("/leave");
  await esha.waitForLoadState("networkidle");
  await esha.getByLabel("Leave type").selectOption("CL");
  await esha.getByLabel("From", { exact: true }).fill(start);
  await esha.getByLabel("To", { exact: true }).fill(end);
  await expect(
    esha
      .getByRole("form", { name: "Request leave" })
      .getByText("2 working days"),
  ).toBeVisible();
  await esha.getByRole("button", { name: "Submit request" }).click();
  await expect(
    esha.getByRole("status").filter({ hasText: "Sent for approval" }),
  ).toBeVisible();

  // The delegate's link, from the development outbox (HR sees everyone's messages; others only
  // their own).
  const hr = await signIn(browser, "hr@example.com");
  await hr.goto("/dev/outbox");
  const message = hr
    .locator(`li[data-recipient="${DELEGATE_ID}"]`)
    .filter({ hasText: "Leave request from Esha Employee" })
    .first();
  await expect(message).toBeVisible();
  const href = await message
    .getByRole("link", { name: "Open link" })
    .getAttribute("href");
  const path = new URL(href!).pathname;

  const anon = await (await browser.newContext()).newPage();
  await anon.goto(path);
  await expect(
    anon.getByRole("heading", { name: "Leave request from Esha Employee" }),
  ).toBeVisible();
  await expect(anon.getByText("2 working days")).toBeVisible();
  await anon.waitForLoadState("networkidle");
  await anon.getByRole("button", { name: "Approve" }).click();
  await expect(
    anon
      .getByRole("status")
      .filter({ hasText: "Approved. Esha has been notified." }),
  ).toBeVisible();
  await anon.goto(path);
  await expect(
    anon.getByRole("heading", { name: "This link has already been used" }),
  ).toBeVisible();

  // Esha sees the decision and the timeline.
  await esha.goto("/leave");
  const row = esha
    .getByRole("listitem")
    .filter({ hasText: "Casual leave" })
    .filter({ hasText: "Approved" })
    .first();
  await expect(row).toBeVisible();
  await row.getByRole("link").click();
  const timeline = esha.getByRole("region", { name: "Timeline" }).or(
    esha.locator("section", {
      has: esha.getByRole("heading", { name: "Timeline" }),
    }),
  );
  await expect(timeline).toContainText("Submitted by Esha Employee");
  await expect(timeline).toContainText(
    `Assigned to ${DELEGATE_NAME} (delegate)`,
  );
  await expect(timeline).toContainText(`Approved by ${DELEGATE_NAME}`);
  await expect(timeline).toContainText("IST");
});
