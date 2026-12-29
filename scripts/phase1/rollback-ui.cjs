/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// Rollback proof: the application from before Phase 1 on the Phase 1 database, in a real browser. LOCAL ONLY.
// Usage: APP_URL DB_URL  node rollback-ui.cjs <screenshot-dir>
const { chromium } = require("playwright"), { execFileSync } = require("node:child_process"), fs = require("node:fs"), path = require("node:path");
const ExcelJS = require(path.join(__dirname, "../../node_modules/exceljs"));
const APP = process.env.APP_URL, DB = process.env.DB_URL, dir = process.argv[2], PW = "Test-Password-1!";
for (const u of [APP, DB]) if (!["127.0.0.1", "localhost"].includes(new URL(u).hostname)) { console.error("Refusing non-local host"); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const sql = (q) => execFileSync("psql", [DB, "-At", "-c", q], { encoding: "utf8" }).trim();
const out = []; const rec = (id, d, ok, detail = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(4)} ${d}${detail ? "  [" + detail + "]" : ""}`); };
const ONLY = process.env.ONLY?.split(","); // e.g. ONLY=U1,U15 re-runs one check
const step = async (id, d, fn) => { if (ONLY && !ONLY.includes(id)) return; try { const r = await fn(); if (Array.isArray(r)) rec(id, d, r[0], r[1]); else rec(id, d, !!r); } catch (e) { rec(id, d, false, String(e.message).replace(/\s+/g, " ").slice(0, 260)); } };
const errors = [];
async function session(b, email, opt = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], ...opt });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto(APP + "/login"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password").fill(PW);
  await p.getByRole("button", { name: /sign in|log in|login/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); return p;
}
const rows = (p) => p.locator("tbody tr"), row = (p, t) => rows(p).filter({ hasText: t }).first();
const list = async (p, qs = "") => { await p.goto(APP + "/issues" + qs); await p.getByText(/Showing|No matching/).first().waitFor(); await p.waitForTimeout(700); };
const total = async (p) => Number((await p.locator("nav[aria-label='Table pagination']").innerText()).match(/of\s+([\d,]+)/)?.[1] ?? 0);
const shot = (p, n, o = {}) => p.screenshot({ path: `${dir}/${n}.png`, ...o });
const f = (p, k) => p.locator(`[data-field-key=${k}]`).locator("input,textarea,select").first();
const openAll = async (p) => { const c = p.locator("button[aria-expanded=false][id$='-trigger']"); while (await c.count()) await c.first().click(); };
const put = async (p, k, v) => { await openAll(p); await f(p, k).fill(v); await openAll(p); await f(p, k).press("Tab"); };
const save = async (p, name) => { await p.getByRole("button", { name }).click(); await p.getByText(/Issue (created|updated)/).first().waitFor(); };
const search = async (p, t) => { await p.getByLabel("Search", { exact: true }).first().fill(t); await p.waitForTimeout(1300); };
const all = () => ["device_status", "hardware", "storage", "replacements"].map((x) => sql(`select coalesce(string_agg(to_jsonb(x)::text, chr(10) order by id),'') from ${x} x`)).join("\n").split("\n");
(async () => {
  const b = await chromium.launch(); let t, before;
  const I = "TEST-IMEI-UI-ROLLBACK", V = "TEST-VEH-0002";
  await step("R0", "Two visits exist, saved under Phase 1", async () => { for (const [h, i] of [[111, 1], [222, 2]]) sql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='test.tech1@example.invalid'),'role','authenticated')::text, true); set local role authenticated; select public.create_maintenance_record('${JSON.stringify({ vehicle_number: V, imei: I, issue_type: "SSD", power_on_hours: h, disk_health: true, records_missing_readings: true })}'::jsonb); commit`); before = all(); return [sql(`select count(*) from issues i join device d on d.id=i.device_id where imei='${I}'`) === "2", before.length + " stored readings"]; });
  await step("R1", "Sign in and list with the earlier application", async () => { t = await session(b, "test.tech1@example.invalid"); await list(t); await search(t, I); await shot(t, "1-old-list"); return (await rows(t).count()) === 2; });
  await step("R2", "It adds a visit: every earlier reading is unchanged", async () => { await t.getByRole("button", { name: "Add issue" }).click(); await put(t, "vehicleNumber", V); await put(t, "imei", I); await openAll(t); await put(t, "issueType", "PMM"); await put(t, "powerOnHours", "333"); await save(t, "Create record"); const now = new Set(all()); return [before.every((x) => now.has(x)), `${before.length} compared field by field, ${now.size - before.length} added`]; });
  await step("R3", "It edits the newest visit: earlier visits are unchanged", async () => { await list(t); await search(t, I); await rows(t).first().getByRole("button", { name: "Edit" }).click(); await openAll(t); await put(t, "lifetime", "55"); await save(t, "Save changes"); const now = new Set(all()); return [before.every((x) => now.has(x)) && sql(`select s.lifetime from issues i join device d on d.id=i.device_id join storage s on s.issue_id=i.id where imei='${I}' order by i.created_at desc limit 1`) === "55"]; });
  const refused = async (n, x) => { const s = all().join(); await t.getByRole("button", { name: x }).click(); await t.waitForTimeout(1500); await shot(t, n); const m = (await t.innerText("body")).match(/[^\n]*(confirm|newest|update the app|reload|refresh)[^\n]*/i)?.[0]; return [all().join() === s && !!m, m]; };
  await step("R4", "It edits an older visit: refused with a message, nothing changes", async () => { await list(t); await search(t, I); await rows(t).last().getByRole("button", { name: "Edit" }).click(); await openAll(t); await put(t, "lifetime", "66"); return refused("2-old-edit-refused", "Save changes"); });
  await step("R5", "It adds a visit on an unknown vehicle: refused with a message, nothing is created", async () => { await list(t); await t.getByRole("button", { name: "Add issue" }).click(); await put(t, "vehicleNumber", "TEST-VEH-NOT-THERE"); await put(t, "imei", I); await openAll(t); await put(t, "issueType", "PMM"); const r = await refused("3-old-new-vehicle-refused", "Create record"); return [r[0] && sql("select count(*) from vehicles where vehicle_number='TEST-VEH-NOT-THERE'") === "0", r[1]]; });
  await step("R6", "No page errors", async () => [errors.length === 0, errors[0]]);
  console.log(`\n${out.filter(Boolean).length}/${out.length} passed`); await b.close(); process.exit(out.every(Boolean) ? 0 : 1);
})();
