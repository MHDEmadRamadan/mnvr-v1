import { ADMIN, ADMIN_ONLY, EVERYONE, expect, FORWARDED, open, TECHNICIAN, test } from "./pages";

const ADMIN_API = ["/api/admin/users", ...["command-center", "employees", "export", "investigation", "jordan", "query", "reliability"].map((name) => `/api/analytics/${name}`)];

test.describe("a visitor who is not signed in", () => {
  for (const path of [...EVERYONE, ...ADMIN_ONLY, ...FORWARDED]) {
    test(`is sent to sign-in from ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    });
  }
  for (const path of ADMIN_API) {
    test(`gets nothing from ${path}`, async ({ request }) => {
      expect([401, 403]).toContain((await request.get(path)).status());
    });
  }
});

test.describe("a technician", () => {
  test.use(TECHNICIAN);
  for (const path of EVERYONE) {
    test(`can open ${path}`, async ({ page }) => {
      await open(page, path);
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }
  for (const path of [...ADMIN_ONLY, ...FORWARDED]) {
    test(`cannot open ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/unauthorized/);
    });
  }
  for (const path of ADMIN_API) {
    test(`gets nothing from ${path}, even with a valid session`, async ({ page, request }) => {
      await open(page, "/issues");
      const token = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
        return key ? JSON.parse(localStorage.getItem(key)!).access_token : null;
      });
      expect(token).toBeTruthy();
      const response = await request.get(path, { headers: { Authorization: `Bearer ${token}` } });
      expect([401, 403]).toContain(response.status());
    });
  }
  test("sees no Delete button", async ({ page }) => {
    await open(page, "/issues");
    await expect(page.getByRole("button", { name: "View" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  });
});

test.describe("an admin", () => {
  test.use(ADMIN);
  for (const path of [...EVERYONE, ...ADMIN_ONLY]) {
    test(`can open ${path}`, async ({ page }) => {
      await open(page, path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.getByText(/went wrong|failed to load|could not be loaded|not configured/i)).toHaveCount(0);
    });
  }
  for (const path of FORWARDED) {
    test(`is forwarded from the old address ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForURL((url) => ADMIN_ONLY.includes(url.pathname));
    });
  }
});
