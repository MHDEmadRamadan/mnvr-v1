/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// VC-6 browser checks: lost answers, outdated copies, readings without a form field, full details, long lists. LOCAL ONLY.
// Needs the local Supabase with VC-6 applied, the local test users, and the app on APP_URL with NEXT_PUBLIC_VISITS_V2=1.
// Usage: APP_URL=… LOCAL_DB_URL=… node scripts/ui/vc6-visits-ui-test.cjs <screenshot-dir>
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const APP = process.env.APP_URL || "http://localhost:3000", DB = process.env.LOCAL_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
for (const u of [APP, DB]) if (!["127.0.0.1", "localhost"].includes(new URL(u).hostname)) { console.error("Refusing non-local host"); process.exit(2); }
const S = Date.now().toString().slice(-7), I = (n) => `TEST-VC6-${S}-${n}`, dir = process.argv[2] || "/tmp", out = [];
const sql = (q) => execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-At", "-c", q], { encoding: "utf8" }).trim();
const step = async (d, fn) => { let ok = false, note = ""; try { [ok, note = ""] = [await fn()].flat(); } catch (e) { note = String(e.message).split("\n")[0].slice(0, 200); } out.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${d}${note ? `  [${note}]` : ""}`); };
const session = async (b, email) => { const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); await p.goto(APP + "/login"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password").fill("Test-Password-1!"); await p.getByRole("button", { name: /sign in/i }).click(); await p.waitForURL(/issues/); return p; };
const fill = async (p, imei, note) => { await p.goto(APP + "/visits/new"); await p.locator("input[name=imei]").fill(imei); await p.getByRole("radio", { name: "No" }).check(); await p.locator("[name=general_note]").fill(note); };
const visits = (imei) => Number(sql(`select count(*) from visits v join mnvr_devices d on d.id=v.device_id where d.imei='${imei}'`));
const saved = (p) => p.waitForURL(/\/visits\/[0-9a-f-]{36}$/);
/** The database saves, but the answer never arrives. */
const loseNextAnswer = (p) => p.route(/rpc\/create_visit/, async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });

(async () => {
  const b = await chromium.launch(), t = await session(b, "test.tech1@example.invalid"), a = await session(b, "test.admin@example.invalid");
  sql(`insert into mnvr_devices (imei, is_test_data) values ('${I("A")}', true), ('${I("B")}', true), ('${I("LIST")}', true)`);

  await step("Save again after a lost answer opens the saved visit, and there is only one", async () => { await fill(t, I("A"), "lost"); await loseNextAnswer(t); await t.getByRole("button", { name: "Save" }).click(); await t.getByRole("button", { name: "Save", exact: true }).and(t.locator(":enabled")).waitFor(); const n = visits(I("A")); await t.getByRole("button", { name: "Save" }).click(); await saved(t); return [n === 1 && visits(I("A")) === 1, `${visits(I("A"))} visit`]; });
  await step("Changes typed after a lost answer are not dropped without a word", async () => { await fill(t, I("B"), "first"); await loseNextAnswer(t); await t.getByRole("button", { name: "Save" }).click(); await t.getByRole("button", { name: "Save", exact: true }).and(t.locator(":enabled")).waitFor(); await t.locator("[name=general_note]").fill("second"); await t.getByRole("button", { name: "Save" }).click(); await t.getByText("Your first attempt was saved after all").waitFor(); await t.screenshot({ path: dir + "/saved-after-all.png" }); await t.getByRole("link", { name: "Open the saved visit" }).click(); await saved(t); await t.getByText("first", { exact: true }).waitFor(); return visits(I("B")) === 1; });

  const id = sql(`select v.id from visits v join mnvr_devices d on d.id=v.device_id where d.imei='${I("A")}'`);
  sql(`insert into visit_storage_readings (visit_id, drive_role, model, waf, bootable) values ('${id}', 'os', 'TEST-SSD', '1.2', 'yes')`);
  sql(`insert into visit_component_issues (visit_id, component_id, issue_slot, issue, ssd_error_detail) select '${id}', id, 'ssd', 'TEST issue', 'TEST ata2.00' from components where code='ssd_storage'`);
  sql(`insert into visit_actions (visit_id, action_type_id, conversion_from, conversion_details) select '${id}', id, 'V2', 'TEST conversion note' from action_types where code='platform_conversion'`);
  sql(`update visits set customer_id=(select id from customers order by sort_order limit 1), device_condition_id=(select id from device_condition_types order by sort_order limit 1), location_other='TEST yard' where id='${id}'`);
  await step("The details show customer, condition, location, error detail and conversion", async () => { await a.goto(`${APP}/visits/${id}`); await a.getByText("TEST ata2.00").waitFor(); const x = await a.locator("main").innerText(), want = [sql("select name from customers order by sort_order limit 1"), sql("select name from device_condition_types order by sort_order limit 1"), "TEST yard", "TEST conversion note", "V2 → Not recorded", "WAF", "1.2"]; const missing = want.filter((w) => !x.includes(w)); await a.screenshot({ path: dir + "/details.png", fullPage: true }); return [!missing.length, missing.join()]; });
  await step("Editing a note keeps the drive readings that have no field in the form", async () => { await a.getByRole("button", { name: "Edit", exact: true }).click(); await a.locator("[name=general_note]").fill("note changed"); await a.getByRole("button", { name: "Save" }).click(); await a.getByText("Saved. Status").waitFor(); const r = sql(`select waf||'/'||bootable from visit_storage_readings where visit_id='${id}'`); return [r === "1.2/yes", r]; });
  await step("Two people edit one visit: the second save is refused, and the first stays", async () => { await t.goto(`${APP}/visits/${id}`); await t.getByRole("button", { name: "Edit", exact: true }).click(); await t.locator("[name=general_note]").fill("technician"); await a.getByRole("button", { name: "Edit", exact: true }).click(); await a.locator("[name=general_note]").fill("admin"); await a.getByRole("button", { name: "Save" }).click(); await a.getByText("Saved. Status").waitFor(); await t.getByRole("button", { name: "Save" }).click(); await t.getByText(/This visit changed after you opened it/).waitFor(); await t.screenshot({ path: dir + "/changed-meanwhile.png" }); const kept = await t.locator("[name=general_note]").inputValue(), n = sql(`select general_note from visits where id='${id}'`); return [n === "admin" && kept === "technician", n]; });
  await step("A platform conversion is chosen from V1, V2 and V3", async () => { await t.goto(APP + "/visits/new"); await t.getByLabel("Platform conversion").check(); return (await t.getByLabel("To platform").locator("option").allInnerTexts()).join() === "To…,V1,V2,V3"; });
  await step("The technician cannot open a visit in the recycle bin by its address", async () => { await a.goto(`${APP}/visits/${id}`); await a.getByRole("button", { name: "Move to Recycle Bin" }).click(); await a.getByRole("dialog").getByRole("button", { name: "Move to Recycle Bin" }).click(); await a.getByText("Moved to the Recycle Bin.").waitFor(); await t.goto(`${APP}/visits/${id}`); await t.getByText("Visit not found").waitFor(); return true; });

  await step("A list of more than 1,000 visits can be read to the end", async () => {
    sql(`insert into visits (device_id, technician_id, is_jordan, status, first_saved_at, edit_window_ends_at, resolved_at, closed_at, closure_type, is_test_data)
         select d.id, p.id, false, 'closed', x, x + interval '24 hours', x, x + interval '24 hours', 'auto_edit_window', true
         from mnvr_devices d, profiles p, generate_series(1, 1150) g, lateral (select date_trunc('hour', now()) - interval '40 days' - (g / 2) * interval '1 minute' as x) q where d.imei='${I("LIST")}' and p.email='test.tech1@example.invalid'`);
    const all = Number(sql("select count(*) from visits where deleted_at is null")); await a.goto(APP + "/visits"); const more = a.getByRole("button", { name: "Show older visits" }); await a.locator("tbody tr").first().waitFor();
    for (let n = await a.locator("tbody tr").count(); await more.count(); ) { await more.click(); await a.waitForFunction((k) => document.querySelectorAll("tbody tr").length > k, n); n = await a.locator("tbody tr").count(); await a.getByText(/^Loading…$/).waitFor({ state: "detached" }); }
    const links = await a.locator("tbody tr a").evaluateAll((l) => new Set(l.map((e) => e.href)).size); await a.getByText(`Showing all ${all} visits.`).waitFor(); return [links === all, `${links} of ${all}`]; });
  await step("Search and status filter on the server, and stay after opening a visit", async () => {
    const box = a.getByLabel("Search visits"), rows = a.locator("tbody tr"), only = (t) => a.waitForFunction((x) => { const r = [...document.querySelectorAll("tbody tr")]; return r.length > 0 && r.every((e) => e.innerText.includes(x)); }, t);
    await a.goto(APP + "/visits"); await rows.first().waitFor(); await box.fill(I("A").toLowerCase()); await a.getByText("No visits match").waitFor(); // the visit of device A is in the Recycle Bin
    await box.fill(I("B")); await only(I("B")); const n = await rows.count();
    await rows.first().locator("a").click(); await a.getByText("Status history").waitFor(); await a.goBack(); await only(I("B")); const kept = await box.inputValue();
    await a.getByLabel("Status", { exact: true }).selectOption("monitoring"); await a.getByText("No visits match").waitFor(); await a.getByRole("button", { name: "Show all visits" }).click(); await a.waitForFunction(() => document.querySelectorAll("tbody tr").length > 50);
    await a.getByLabel("Status", { exact: true }).selectOption("monitoring"); await a.waitForFunction(() => { const r = [...document.querySelectorAll("tbody tr")]; return r.length > 0 && r.every((e) => /monitoring/i.test(e.innerText)); });
    await a.locator("aside").getByRole("link", { name: /Visits/ }).click(); await a.waitForFunction(() => document.querySelectorAll("tbody tr").length > 50);
    return [n === 1 && kept === I("B") && !a.url().includes("?"), `${n} visit, box “${kept}”`];
  });
  await step("A failed list says so and is not shown as empty", async () => { await a.route(/rest\/v1\/visits/, (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"boom"}' }), { times: 1 }); await a.goto(APP + "/visits"); await a.getByText("Visits could not be loaded").waitFor(); const empty = await a.getByText("No visits yet").count(); await a.getByRole("button", { name: "Try again" }).click(); await a.locator("tbody tr").first().waitFor(); return empty === 0; });
  await b.close(); console.log(`${out.filter(Boolean).length}/${out.length} passed`); process.exit(out.every(Boolean) ? 0 : 1);
})();
