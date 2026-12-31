import { expect, test as base, type Page } from "@playwright/test";

export const EVERYONE = ["/issues", "/profile"];
export const ADMIN_ONLY = [
  "/issues/recycle-bin",
  "/admin/users",
  "/analytics/command-center",
  "/analytics/investigation",
  "/analytics/reliability",
  "/analytics/jordan",
  "/analytics/employees",
  "/analytics/results",
];
/** Old addresses that now forward to one of the pages above. They must stay closed to technicians too. */
export const FORWARDED = ["/analytics/chronic", "/analytics/entities", "/analytics/parts", "/analytics/trust", "/reports"];
export const ADMIN = { storageState: "test-results/auth/admin.json" };
export const TECHNICIAN = { storageState: "test-results/auth/technician.json" };

/** Fails a test on any uncaught page error and on any attempt to reach a hosted Supabase project. */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ context, page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
      await context.route(/supabase\.co/, (route) => {
        problems.push(`request to a hosted project: ${new URL(route.request().url()).host}`);
        return route.abort();
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens a page and waits until its data has arrived. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
}
export { expect };
