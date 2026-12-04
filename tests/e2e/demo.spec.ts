import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/**
 * The live demo, step by step as in docs/DEMO_SCRIPT.md. Runs in its own Playwright project after
 * every other spec, because each run starts from `pnpm demo:reset`. Prove it is stable with:
 *   pnpm test:demo
 */
const DEMO = join(process.cwd(), "tests/fixtures/demo");
const FILES = [
  "head_office_master.xlsx",
  "store_staff_2024.csv",
  "payroll_bank_details.xlsx",
  "joining_form_scan.png",
];
const DELEGATE = "10000000-0000-4000-8000-000000000006";

async function signIn(
  browser: Browser,
  email: string,
  viewport?: { width: number; height: number },
): Promise<Page> {
  const page = await (
    await browser.newContext(viewport ? { viewport } : {})
  ).newPage();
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
/** A Monday 4 weeks ahead: clear of the planted requests, 2 working days with Tuesday. */
function nextMondayAhead() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 28);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d;
}

/** Every step is reached by clicking (checklist: no typed URLs). */
async function nav(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name, exact: true })
    .click();
  await page.waitForLoadState("networkidle");
}

const summaryValue = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("xpath=following-sibling::dd");

// The reset (about 30 s) and the import share this budget with the test.
test.describe.configure({ timeout: 420_000 });

test.beforeEach(() => {
  execFileSync("pnpm", ["demo:reset"], { stdio: "ignore", timeout: 240_000 });
});

test("the demo script runs end to end", async ({ browser }) => {
  // 0:15 Imports (HR): four files that disagree, plus a scanned form.
  const hr = await signIn(browser, "hr@example.com");
  await nav(hr, "Imports");
  await hr.getByRole("link", { name: "New import" }).click();
  await expect(hr.getByRole("heading", { name: "New import" })).toBeVisible();
  await hr.waitForLoadState("networkidle");
  await hr
    .getByLabel("Choose files")
    .setInputFiles(FILES.map((f) => join(DEMO, f)));
  await expect(
    hr.getByRole("heading", { name: "Selected files (4)" }),
  ).toBeVisible();
  await hr.getByRole("button", { name: "Upload and continue" }).click();

  // 0:30 Mapping: proposed from headers and masked samples only.
  await expect(
    hr.getByRole("heading", { name: "Check column mapping" }),
  ).toBeVisible({ timeout: 60_000 });
  await hr.waitForLoadState("networkidle");
  await expect(hr.getByText(/FAKEP\d{4}Z/)).toHaveCount(0);
  await expect(
    hr.getByRole("heading", { name: "Scanned forms" }),
  ).toBeVisible();
  await hr.getByRole("button", { name: "Confirm and import" }).click();

  // 0:45 Summary: 136 rows became 102 new people, 28 linked, 6 for a human.
  await expect(hr.getByRole("heading", { name: "Import summary" })).toBeVisible(
    { timeout: 180_000 },
  );
  await expect(summaryValue(hr, "Rows read")).toHaveText("136");
  await expect(summaryValue(hr, "Employees created")).toHaveText("102");
  await expect(summaryValue(hr, "Auto-linked")).toHaveText("28");
  await expect(summaryValue(hr, "Sent to review")).toHaveText("6");

  // 1:00 Review queue: each value shows its source; HR picks; the merge can be undone.
  await hr
    .getByRole("link", { name: "View review items for this import" })
    .click();
  await expect(hr.getByRole("heading", { name: "Review queue" })).toBeVisible();
  const items = hr.getByRole("main").getByRole("listitem");
  await expect(items).toHaveCount(6);
  await items
    .filter({ hasText: "store_staff_2024.csv" })
    .first()
    .getByRole("link")
    .click();
  await expect(hr.getByRole("table")).toBeVisible();
  await hr.waitForLoadState("networkidle");
  const phoneRow = hr
    .getByRole("row")
    .filter({ has: hr.getByRole("rowheader", { name: /Phone/ }) });
  await phoneRow.getByRole("radio").nth(1).check();
  await hr.getByRole("button", { name: "Link and save choices" }).click();
  await expect(hr.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await expect(hr.getByRole("main").getByRole("listitem")).toHaveCount(5);

  // 1:15 Esha asks for two days of leave from her phone (360 × 740).
  const monday = nextMondayAhead();
  const esha = await signIn(browser, "employee@example.com", {
    width: 360,
    height: 740,
  });
  await nav(esha, "Leave");
  await esha.waitForLoadState("networkidle");
  expect(
    await esha.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await esha.getByLabel("Leave type").selectOption("CL");
  await esha.getByLabel("From", { exact: true }).fill(iso(monday));
  await esha
    .getByLabel("To", { exact: true })
    .fill(iso(new Date(monday.getTime() + 86_400_000)));
  await esha.getByRole("button", { name: "Submit request" }).click();
  await expect(
    esha.getByRole("status").filter({ hasText: "Sent for approval" }),
  ).toBeVisible();

  // 1:25 Manoj is on leave, so the delegate got a one-tap link; approve it logged out.
  await nav(hr, "Outbox");
  const message = hr
    .locator(`li[data-recipient="${DELEGATE}"]`)
    .filter({ hasText: "Leave request from Esha Employee" })
    .first();
  await expect(message).toBeVisible();
  const href = await message
    .getByRole("link", { name: "Open link" })
    .getAttribute("href");
  const anon = await (
    await browser.newContext({ viewport: { width: 360, height: 740 } })
  ).newPage();
  await anon.goto(new URL(href!).pathname);
  await expect(
    anon.getByRole("heading", { name: "Leave request from Esha Employee" }),
  ).toBeVisible();
  await anon.waitForLoadState("networkidle");
  await anon.getByRole("button", { name: "Approve" }).click();
  await expect(
    anon
      .getByRole("status")
      .filter({ hasText: "Approved. Esha has been notified." }),
  ).toBeVisible();

  // 1:45 Payroll check (Pooja): the planted stories, plus the shared account from the import.
  const pooja = await signIn(browser, "payroll@example.com");
  await nav(pooja, "Payroll inputs");
  await pooja.waitForLoadState("networkidle");
  await pooja.getByRole("button", { name: "Run pre-payroll check" }).click();
  await expect(
    pooja.getByRole("heading", { name: /^Pre-payroll check: / }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(
    pooja
      .getByRole("status")
      .filter({ hasText: "4 critical issues block export" }),
  ).toBeVisible();
  const critical = pooja.getByRole("region", { name: /^Critical/ });
  for (const story of [
    /Absent on .* with no approved leave/,
    "No bank account or IFSC on file",
    "Shares a bank account with Nimbus Demo 012",
    "Shares a bank account with Nimbus Demo 011",
  ])
    await expect(critical.getByText(story).first()).toBeVisible();
  await expect(
    pooja.getByRole("button", { name: "Generic CSV" }),
  ).toBeDisabled();

  // 2:20 Manoj tries to see a teammate's salary: refused and logged.
  const manoj = await signIn(browser, "manager@example.com");
  await nav(manoj, "Employees");
  await manoj.getByRole("link", { name: "Esha Employee" }).click();
  await expect(
    manoj.getByRole("heading", { name: "Esha Employee" }),
  ).toBeVisible();
  await manoj.waitForLoadState("networkidle");
  await manoj
    .getByRole("button", { name: "Try to view Monthly gross (payroll input)" })
    .click();
  await manoj
    .getByLabel("Reason (at least 10 characters)")
    .fill("Checking what my team earns");
  await manoj
    .getByRole("dialog")
    .getByRole("button", { name: "Try to view" })
    .click();
  await expect(
    manoj
      .getByRole("alert")
      .filter({ hasText: /^.*Blocked: your role can't see/ }),
  ).toBeVisible();

  // 2:30 Esha sees the blocked attempt.
  await nav(esha, "Privacy");
  await esha.getByRole("link", { name: "Denied" }).click();
  await expect(esha).toHaveURL(/filter=denied/);
  const blocked = esha
    .getByRole("listitem")
    .filter({ hasText: "Salary" })
    .first();
  await expect(blocked).toContainText("Blocked");
  await expect(blocked).toContainText("Manoj Manager (Manager)");

  // 2:40 Dashboard: freshness, approval time, errors caught, all live.
  await hr.getByRole("link", { name: "← Home" }).click();
  await hr.waitForLoadState("networkidle");
  for (const tile of [
    "Headcount",
    "Org freshness score",
    "Pending approvals",
    "Median approval time (30 days)",
    "Open review items",
    "Unauthorized views blocked (30 days)",
  ])
    await expect(hr.getByText(tile, { exact: true })).toBeVisible();
  await expect(
    hr
      .getByText("Headcount", { exact: true })
      .locator("xpath=following-sibling::dd"),
  ).toHaveText("128");
  await expect(
    hr
      .getByText("Unauthorized views blocked (30 days)", { exact: true })
      .locator("xpath=following-sibling::dd"),
  ).not.toHaveText("0");
});
