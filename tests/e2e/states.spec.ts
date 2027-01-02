import type { Route } from "@playwright/test";
import { ADMIN, expect, test } from "./pages";

// A page that is loading or failed must say so. Zeros and "nothing here" would read as real results.
test.use(ADMIN);

const ANALYTICS = ["command-center", "investigation", "reliability", "jordan", "employees"];
const fail = (route: Route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' });

for (const name of ANALYTICS) {
  test(`analytics ${name}: loading, failure and retry`, async ({ page }) => {
    let broken = true;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/analytics\//, async (route) => {
      if (!broken) return route.continue();
      await held;
      return fail(route);
    });
    await page.goto(`/analytics/${name}`);
    await expect(page.getByRole("status", { name: "Loading numbers" })).toBeVisible();
    await expect(page.getByRole("button", { name: /see records/i })).toHaveCount(0);
    release();
    await expect(page.getByText("The numbers could not be loaded")).toBeVisible();
    await expect(page.getByRole("button", { name: /see records/i })).toHaveCount(0);
    broken = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: /issues|records/i }).first()).toBeVisible();
    await expect(page.getByText("The numbers could not be loaded")).toHaveCount(0);
  });
}

test("recycle bin: a failed load does not look like an empty bin", async ({ page }) => {
  await page.route(/\/rest\/v1\/(issues|rpc)/, fail);
  await page.goto("/issues/recycle-bin");
  await expect(page.getByText("Deleted issues could not be loaded")).toBeVisible();
  await expect(page.getByText("Recycle Bin is empty")).toHaveCount(0);
});

test("an unknown address has a way back", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to Issues" }).click();
  await expect(page).toHaveURL(/\/issues/);
});
