import type { Page } from "@playwright/test";
import { expect, open, test } from "./pages";

// Pictures of the main screens with invented data. A test fails when a screen looks different.
// After a wanted design change, run `npm run e2e:visual:update` and review the new pictures in the pull request.
async function picture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  // A table sets its column widths from its text, so a masked date still moves the columns when its length changes.
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.nodeValue ?? "";
      const fixed = text.replace(/^(Created )?[A-Z][a-z]{2} \d{1,2}, 20\d\d$/, "$1Dec 31, 2026");
      if (fixed !== text) walker.currentNode.nodeValue = fixed;
    }
  });
  await expect(page).toHaveScreenshot(`${name}.png`, {
    // These two change with the calendar.
    mask: [page.getByText("This month", { exact: true }).locator(".."), page.getByText(/^(Created )?[A-Z][a-z]{2} \d{1,2}, 20\d\d$/)],
  });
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
