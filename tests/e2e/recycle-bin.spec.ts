import type { Page } from "@playwright/test";
import { ADMIN, expect, open, TECHNICIAN, test } from "./pages";

// Deletes one invented record and restores it, so it runs after the tests that only read.
const API = process.env.API_URL ?? "", KEY = process.env.ANON_KEY ?? "";

/** A call to the API with the session of the person who is signed in on this page. */
async function api(page: Page, path: string, body?: unknown) {
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    return key ? (JSON.parse(localStorage.getItem(key)!).access_token as string) : "";
  });
  const headers = { apikey: KEY, Authorization: `Bearer ${token}` };
  const response = await (body ? page.request.post(API + path, { headers, data: body }) : page.request.get(API + path, { headers }));
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return response.json();
}

test("a deleted record leaves a technician's open list at once and cannot be read", async ({ browser, baseURL }) => {
  const technician = await (await browser.newContext({ ...TECHNICIAN, baseURL })).newPage();
  const admin = await (await browser.newContext({ ...ADMIN, baseURL })).newPage();
  const frames: string[] = [];
  technician.on("websocket", (ws) => ws.on("framereceived", (f) => frames.push(String(f.payload))));
  const heard = (word: string) => frames.filter((f) => f.includes("issues-removed") && f.includes(word)).length;
  await open(technician, "/issues");
  await expect.poll(() => heard('"ok"'), { timeout: 10_000 }).toBeGreaterThan(0);
  await open(admin, "/issues");

  const [record] = await api(technician, "/rest/v1/issues?select=id,device!inner(imei),storage!inner(id)&deleted_at=is.null&order=created_at.desc&limit=1");
  const row = technician.getByText(record.device.imei, { exact: true });
  const before = await row.count();
  expect(before).toBeGreaterThan(0);
  const reads = (page: Page, table: string, column: string) => api(page, `/rest/v1/${table}?select=id&${column}=eq.${record.id}`).then((r) => r.length);

  await api(admin, "/rest/v1/rpc/delete_maintenance_records", { p_issue_ids: [record.id] });
  try {
    await expect.poll(() => row.count(), { timeout: 10_000 }).toBeLessThan(before);
    expect(heard(record.id), "the database's own notice arrived").toBe(1);
    for (const [table, column] of [["issues", "id"], ["storage", "issue_id"], ["device_status", "issue_id"], ["hardware", "issue_id"], ["replacements", "issue_id"]]) {
      expect(await reads(technician, table, column), `technician reads ${table}`).toBe(0);
    }
    expect(await reads(admin, "issues", "id")).toBe(1);
    expect(await reads(admin, "storage", "issue_id")).toBe(1);
  } finally {
    await api(admin, "/rest/v1/rpc/restore_maintenance_records", { p_issue_ids: [record.id] });
  }
  await expect.poll(() => row.count(), { timeout: 10_000 }).toBe(before);
  expect(await reads(technician, "issues", "id")).toBe(1);
});
