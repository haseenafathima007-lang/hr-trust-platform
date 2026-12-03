import { expect, test } from "@playwright/test";

test("the landing page has the app title", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("HR Trust");
});
