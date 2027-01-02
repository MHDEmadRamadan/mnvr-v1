/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// VC-5 browser checks for the visit-centric screens. LOCAL ONLY.
// Needs: local Supabase with VC-1..VC-4 applied and the VC-4 dataset loaded,
// `next dev` on APP_URL with NEXT_PUBLIC_VISITS_V2=1, and the local test users.
// Usage: node scripts/ui/vc5-visits-ui-test.cjs <screenshot-dir>
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const APP = process.env.APP_URL || "http://localhost:3000";
const DB = process.env.LOCAL_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const PW = "Test-Password-1!";
const NEW_IMEI = "TEST-VC5-IMEI-" + Date.now();
const shots = process.argv[2] || "/tmp";
const out = [];
const rec = (id, d, ok, detail = "") => {
  out.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(4)} ${d}${detail ? "  [" + detail + "]" : ""}`);
};
const sql = (q) => execFileSync("psql", [DB, "-At", "-c", q], { encoding: "utf8" }).trim();
const visitOf = (imei, email, extra = "") =>
  sql(`select v.id from visits v join mnvr_devices d on d.id=v.device_id join profiles p on p.id=v.technician_id
       where d.imei='${imei}' and p.email='${email}' ${extra} order by v.first_saved_at limit 1`);

async function login(browser, email) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(APP + "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: /sign in|log in|login/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }).catch(() => {});
  return { ctx, page, errors };
}
const settle = (p) => p.waitForLoadState("networkidle").then(() => p.waitForTimeout(600));

(async () => {
  const browser = await chromium.launch();
  const T = await login(browser, "test.tech1@example.invalid");
  const t = T.page;

  await t.goto(APP + "/visits"); await settle(t);
  const listText = await t.textContent("body");
  rec("V1", "technician sees the visits list with the synthetic visits", /TEST-VC4-IMEI-0001/.test(listText) && /Visits \(new\)/.test(listText));
  await t.screenshot({ path: shots + "/vc5-list.jpg", type: "jpeg", quality: 70 });

  const d4 = visitOf("TEST-VC4-IMEI-0004", "test.tech1@example.invalid");
  await t.goto(APP + "/visits/" + d4); await settle(t);
  const nr = await t.getByText("Not recorded", { exact: true }).count();
  rec("V2", "a reading never recorded is shown as “Not recorded”", nr > 0, `${nr} fields`);
  await t.screenshot({ path: shots + "/vc5-detail-not-recorded.jpg", type: "jpeg", quality: 70, fullPage: true });

  // Unknown IMEI needs explicit confirmation.
  await t.goto(APP + "/visits/new"); await settle(t);
  await t.getByLabel("Device IMEI *").fill(NEW_IMEI);
  await t.getByRole("radio", { name: "No" }).check();
  await t.getByLabel("Vehicle number").fill("TEST-VC5-VEH-1");
  await t.getByLabel("General note").fill("VC-5 UI test visit");
  await t.getByRole("button", { name: "Save" }).click();
  const dlg = t.getByRole("dialog", { name: "Create new device" });
  await dlg.waitFor({ timeout: 10000 }).catch(() => {});
  const shown = await dlg.isVisible();
  const devBefore = sql(`select count(*) from mnvr_devices where imei='${NEW_IMEI}'`);
  rec("V3", "unknown IMEI asks for “Create New Device” and creates nothing yet", shown && devBefore === "0", `device rows=${devBefore}`);
  await t.waitForTimeout(1200);
  const box = await dlg.boundingBox();
  rec("V3b", "the confirmation is scrolled into view, clear of the page header, after Save", !!box && box.y >= 56 && box.y < 900, box ? `y=${Math.round(box.y)}` : "no box");
  await t.screenshot({ path: shots + "/vc5-create-new-device.jpg", type: "jpeg", quality: 70 });
  rec("V3c", "the form is locked while the question is open", await t.getByLabel("Device IMEI *").isDisabled());
  await dlg.getByRole("button", { name: "Create New Device" }).click();
  await t.waitForURL(/\/visits\/[0-9a-f-]{36}$/, { timeout: 15000 }).catch(() => {});
  const newId = (t.url().match(/[0-9a-f-]{36}$/) || [""])[0];
  const row = newId ? sql(`select v.status||'|'||d.imei from visits v join mnvr_devices d on d.id=v.device_id where v.id='${newId}'`) : "";
  rec("V4", "confirming creates the device and a Resolved Normal visit", row === `resolved|${NEW_IMEI}`, row);

  // Own visit inside the window: edit, status untouched.
  await settle(t);
  await t.getByRole("button", { name: "Edit" }).click();
  await t.getByLabel("General note").fill("VC-5 UI test visit (edited)");
  await t.getByRole("button", { name: "Save" }).click();
  await t.getByText("Saved. Status and timers are unchanged.").waitFor({ timeout: 10000 }).catch(() => {});
  const after = sql(`select general_note||'|'||status||'|'||(edit_window_ends_at = first_saved_at + interval '24 hours') from visits where id='${newId}'`);
  await t.getByRole("button", { name: "Edit" }).click();
  rec("V5b", "editing again straight after a save starts from the saved values", (await t.getByLabel("General note").inputValue()) === "VC-5 UI test visit (edited)");
  await t.getByRole("button", { name: "Cancel" }).click();
  rec("V5", "technician edits own visit; status and 24 h deadline unchanged", after === "VC-5 UI test visit (edited)|resolved|true", after);

  // Another technician's visit: no Edit button, and the screen says why.
  const other = visitOf("TEST-VC4-IMEI-0008", "test.tech2@example.invalid");
  await t.goto(APP + "/visits/" + other); await settle(t);
  const editBtns = await t.getByRole("button", { name: "Edit" }).count();
  const why = await t.getByText("Only the visit's technician or an Admin can edit it.").count();
  rec("V6", "technician gets no Edit on another technician's visit", editBtns === 0 && why === 1);
  const adminPanel = await t.getByText("Admin actions").count();
  rec("V7", "technician sees no Admin actions", adminPanel === 0);

  // Admin: administrative close requires a reason.
  const A = await login(browser, "test.admin@example.invalid");
  const a = A.page;
  const jor = visitOf("TEST-VC4-IMEI-0002", "test.tech2@example.invalid", "and v.status='monitoring'");
  await a.goto(APP + "/visits/" + jor); await settle(a);
  const closeBtn = a.getByRole("button", { name: "Close administratively" });
  const disabledEmpty = await closeBtn.isDisabled();
  await a.getByLabel("Closure reason").fill("VC-5 UI test: device returned to customer");
  await closeBtn.click();
  await a.getByText("Closed administratively.").first().waitFor({ timeout: 10000 }).catch(() => {});
  const closed = sql(`select status||'|'||closure_type||'|'||closure_reason from visits where id='${jor}'`);
  rec("V8", "administrative close needs a reason and records it", disabledEmpty && closed === "closed|administrative|VC-5 UI test: device returned to customer", closed);
  const label = await a.getByText("Closed administratively (not resolved)").count();
  rec("V9", "it is labelled as not resolved", label > 0);
  await a.screenshot({ path: shots + "/vc5-admin-close.jpg", type: "jpeg", quality: 70, fullPage: true });

  // Admin: recycle bin round trip on the visit created above.
  await a.goto(APP + "/visits/" + newId); await settle(a);
  await a.getByRole("button", { name: "Move to Recycle Bin" }).click(); await a.getByRole("dialog").getByRole("button", { name: "Move to Recycle Bin" }).click();
  await a.getByText("Moved to the Recycle Bin.").waitFor({ timeout: 10000 }).catch(() => {});
  const del = sql(`select deleted_at is not null from visits where id='${newId}'`);
  await a.goto(APP + "/visits"); await settle(a);
  await a.getByRole("button", { name: "Recycle Bin" }).click(); await settle(a);
  const inBin = (await a.textContent("body")).includes(NEW_IMEI);
  await a.getByRole("row", { name: new RegExp(NEW_IMEI) }).getByRole("button", { name: "Restore" }).click();
  await a.waitForTimeout(1500);
  const restored = sql(`select (deleted_at is null)||'|'||status from visits where id='${newId}'`);
  rec("V10", "Admin moves a visit to the recycle bin and restores it", del === "t" && inBin && restored === "true|resolved", `${del} ${inBin} ${restored}`);

  // Technician cannot see the recycle bin control.
  await t.goto(APP + "/visits"); await settle(t);
  rec("V11", "technician has no recycle-bin control", (await t.getByRole("button", { name: "Recycle Bin" }).count()) === 0);

  rec("V12", "no uncaught page errors", T.errors.length + A.errors.length === 0, [...T.errors, ...A.errors].join(" | ").slice(0, 200));
  await browser.close();
  // Remove the rows this run created (they are not flagged is_test_data because a
  // technician created them through the real screen).
  sql(`begin; select set_config('app.vc_purge','on',true);
       delete from device_profiles where device_id in (select id from mnvr_devices where imei like 'TEST-VC5-IMEI-%');
       delete from visits where device_id in (select id from mnvr_devices where imei like 'TEST-VC5-IMEI-%');
       delete from mnvr_devices where imei like 'TEST-VC5-IMEI-%';
       delete from fleet_vehicles where vehicle_number like 'TEST-VC5-VEH-%'; commit;`);
  rec("V13", "cleanup removed this run's visit and device", sql(`select count(*) from mnvr_devices where imei like 'TEST-VC5-IMEI-%'`) === "0");
  console.log(`\n${out.filter((o) => o.ok).length}/${out.length} passed`);
  process.exit(out.every((o) => o.ok) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
