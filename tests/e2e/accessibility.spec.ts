import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { ADMIN, ADMIN_ONLY, EVERYONE, expect, open, test } from "./pages";

/** WCAG 2.1 A and AA rules that a program can check. Keyboard use and wording still need a person. */
async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    test("/login", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
      await expectAccessible(page);
    });
    test.describe("signed in", () => {
      test.use(ADMIN);
      for (const path of [...EVERYONE, ...ADMIN_ONLY]) {
        test(path, async ({ page }) => {
          await open(page, path);
          await expectAccessible(page);
        });
      }
      test("the add form", async ({ page }) => {
        await open(page, "/issues");
        await page.getByRole("button", { name: "Add issue" }).click();
        await expect(page.getByRole("button", { name: "Create record" })).toBeVisible();
        await expectAccessible(page);
      });
    });
  });
}
