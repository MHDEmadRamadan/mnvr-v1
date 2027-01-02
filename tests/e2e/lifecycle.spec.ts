import type { Page } from "@playwright/test";
import { ADMIN, expect, open, TECHNICIAN, test } from "./pages";

// One visit from the first save to reopening, clicked through by a technician and an Admin. Adds two invented records.
const SHOTS = process.env.SHOTS;
const stamp = Date.now().toString().slice(-7);

const field = (page: Page, key: string) => page.locator(`[data-field-key=${key}]`).locator("input,textarea").first();
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : Promise.resolve());
const details = (page: Page) => page.getByRole("dialog", { name: "Issue details" });
const statusOf = (page: Page) => details(page).getByRole("region", { name: "Visit status" });

async function add(page: Page, imei: string, jordan: boolean) {
  await page.getByRole("button", { name: "Add issue" }).click();
  for (const name of ["Jordan Team"]) {
    const section = page.getByRole("button", { name: new RegExp(name, "i") });
    if ((await section.getAttribute("aria-expanded")) === "false") await section.click();
  }
  await field(page, "vehicleNumber").fill(`TEST-LC-${stamp}`);
  await field(page, "imei").fill(imei);
  await field(page, "issueType").fill("SSD");
  await field(page, "issueType").press("Tab");
  if (jordan) await page.getByLabel("Reported to Jordan").check();
  await shot(page, jordan ? "add-jordan" : "add-normal");
  const create = page.getByRole("button", { name: "Create record" });
  await create.click();
  const question = page.getByRole("alert").getByRole("checkbox");
  const saved = page.getByText(/Visit saved/);
  await expect(question.or(saved).first()).toBeVisible();
  if (await question.count()) {
    await question.check();
    await create.click();
  }
  await expect(saved.first()).toBeVisible();
}

async function view(page: Page, imei: string) {
  await open(page, `/issues?deviceImei=${imei}`);
  await page.getByRole("button", { name: "View" }).first().click();
  await expect(statusOf(page).getByText("Visit saved")).toBeVisible();
}

async function step(page: Page, button: string, reason?: string) {
  await statusOf(page).getByRole("button", { name: button }).click();
  const question = page.getByRole("dialog").last();
  if (reason) {
    await expect(question.getByRole("button", { name: button })).toBeDisabled();
    await question.getByLabel(/Reason/).fill(reason);
  }
  await shot(page, `ask-${button.replaceAll(" ", "-").toLowerCase()}`);
  await question.getByRole("button", { name: button }).click();
}

test("a visit goes from report to Monitoring, Resolved, Closed and back", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const technician = await (await browser.newContext({ ...TECHNICIAN, baseURL })).newPage();
  const admin = await (await browser.newContext({ ...ADMIN, baseURL })).newPage();
  const imei = `TEST-LC-J-${stamp}`;

  await open(technician, "/issues");
  await add(technician, imei, true);
  await view(technician, imei);
  await expect(statusOf(technician).getByText("Monitoring", { exact: true })).toBeVisible();
  for (const name of ["Confirm resolution", "Close without resolution", "Reopen", "Allow editing for 24 hours"]) {
    await expect(statusOf(technician).getByRole("button", { name })).toHaveCount(0);
  }
  await statusOf(technician).getByLabel(/Update or answer/).fill("They ask for the disk log");
  await statusOf(technician).getByRole("button", { name: "Add update" }).click();
  await expect(statusOf(technician).getByText("They ask for the disk log")).toBeVisible();
  await shot(technician, "technician-monitoring");

  // The choice that decides the lifecycle is locked in the edit form.
  await technician.getByRole("button", { name: "Edit issue" }).click();
  const jordan = technician.getByRole("button", { name: /Jordan Team/i });
  if ((await jordan.getAttribute("aria-expanded")) === "false") await jordan.click();
  await expect(technician.getByLabel("Reported to Jordan")).toBeDisabled();
  await technician.getByRole("button", { name: "Cancel" }).click();

  await open(admin, "/issues");
  await admin.getByRole("group", { name: "Visit status" }).getByRole("button", { name: "Monitoring" }).click();
  await expect(admin).toHaveURL(/visitStatus=monitoring/);
  await expect(admin.getByText(imei, { exact: true }).first()).toBeVisible();
  await shot(admin, "admin-monitoring-tab");
  // The technician has the visit open from the Monitoring tab while the Admin confirms it, here from Analytics.
  await open(technician, `/issues?visitStatus=monitoring&deviceImei=${imei}`);
  await technician.getByRole("button", { name: "View" }).first().click();
  await expect(technician.getByRole("button", { name: "Edit issue" })).toBeVisible();
  await open(admin, `/analytics/jordan?deviceImei=${imei}`);
  await admin.getByRole("button", { name: "View" }).first().click();
  await statusOf(admin).getByLabel(/Update or answer/).fill("Half-written answer");
  await step(admin, "Confirm resolution");
  await expect(statusOf(admin).getByText("Resolved", { exact: true })).toBeVisible();
  await expect(statusOf(admin).getByRole("button", { name: "Close visit" })).toBeVisible();
  await expect(statusOf(admin).getByLabel(/Update or answer/)).toHaveValue("Half-written answer");
  await expect(statusOf(technician).getByText("Resolved", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(technician.getByRole("button", { name: "Edit issue" })).toHaveCount(0);
  await view(technician, imei);
  await expect(technician.getByRole("button", { name: "Edit issue" })).toHaveCount(0);
  await expect(statusOf(technician).getByText(/You can no longer edit it/)).toBeVisible();
  await step(admin, "Close visit");
  await expect(statusOf(admin).getByText("Closed", { exact: true }).first()).toBeVisible();
  await step(admin, "Reopen");
  await expect(statusOf(admin).getByText("Monitoring", { exact: true })).toBeVisible();
  await step(admin, "Close without resolution", "No answer from Jordan");
  await expect(statusOf(admin).getByText("Reason: No answer from Jordan")).toBeVisible();
  await step(admin, "Allow editing for 24 hours");
  await expect(statusOf(admin).getByText(/The technician can edit it until/)).toBeVisible();
  await shot(admin, "admin-history");
  await view(technician, imei);
  await expect(technician.getByRole("button", { name: "Edit issue" })).toBeVisible();
});

test("a normal visit is Resolved at once, and the device's other visits are listed", async ({ browser, baseURL }) => {
  const technician = await (await browser.newContext({ ...TECHNICIAN, baseURL })).newPage();
  const imei = `TEST-LC-N-${stamp}`;
  await open(technician, "/issues");
  await add(technician, imei, false);
  await view(technician, imei);
  await expect(statusOf(technician).getByText("Resolved", { exact: true })).toBeVisible();
  await expect(statusOf(technician).getByText(/You can edit it until/)).toBeVisible();
  const others = details(technician).getByRole("region", { name: "Other visits of this device" });
  await expect(others.getByText("This is the only visit recorded for this device.")).toBeVisible();
  await technician.getByRole("button", { name: "Close", exact: true }).last().click();
  await add(technician, imei, false);
  await view(technician, imei);
  await expect(others.getByRole("button")).toHaveCount(1);
  await others.scrollIntoViewIfNeeded();
  await shot(technician, "device-visits");
  await others.getByRole("button").click();
  await expect(statusOf(technician).getByText("Visit saved")).toBeVisible();
});
