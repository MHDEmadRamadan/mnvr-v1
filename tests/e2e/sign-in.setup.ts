import { expect, test as setup } from "@playwright/test";
import { ADMIN, TECHNICIAN } from "./pages";

for (const [email, file] of [
  ["test.admin@example.invalid", ADMIN.storageState],
  ["test.tech1@example.invalid", TECHNICIAN.storageState],
]) {
  setup(`sign in as ${email}`, async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(process.env.TEST_PASSWORD ?? "");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/issues/);
    await page.context().storageState({ path: file });
  });
}
