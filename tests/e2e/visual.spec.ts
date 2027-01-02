import type { Page } from "@playwright/test";
import { expect, open, test } from "./pages";

// Pictures of the main screens with invented data. A test fails when a screen looks different.
// After a wanted design change, run `npm run e2e:visual:update` and review the new pictures in the pull request.
async function picture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  // Accounts are created when the test runs. Show one fixed date: hiding the real one is not enough, because a
  // shorter date ("Jan 2" after "Dec 31") also makes the columns beside it move.
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      text.nodeValue = (text.nodeValue ?? "").replace(/^(Created )?[A-Z][a-z]{2} \d{1,2}, 20\d\d$/, "$1Jan 15, 2026");
    }
  });
  // The count for this month changes with the calendar.
  await expect(page).toHaveScreenshot(`${name}.png`, { mask: [page.getByText("This month", { exact: true }).locator("..")] });
}

test("sign-in", async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: info.project.use.viewport, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  await picture(page, "login");
  await context.close();
});

for (const [name, path] of [["issues", "/issues"], ["profile", "/profile"], ["users", "/admin/users"], ["reliability", "/analytics/reliability"]]) {
  test(name, async ({ page }) => {
    await open(page, path);
    await picture(page, name);
  });
}

test("add form", async ({ page }) => {
  await open(page, "/issues");
  await page.getByRole("button", { name: "Add issue" }).click();
  await expect(page.getByRole("button", { name: "Create record" })).toBeVisible();
  await picture(page, "add-form");
});

test("record details", async ({ page }) => {
  await open(page, "/issues");
  await page.getByRole("button", { name: "View" }).first().click();
  await expect(page.getByRole("dialog").last()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await picture(page, "details");
});
