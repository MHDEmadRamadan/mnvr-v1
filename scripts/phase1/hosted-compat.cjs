/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// The earlier app (OLD_URL), Visits V2 (V2_URL) and a record without a creator (APP_URL), all on the HOSTED TEST database.
// Usage: P1_IMEI APP_URL [SHARE_URL] OLD_URL V2_URL API_URL ANON_KEY TEST_PASSWORD  node hosted-compat.cjs <screenshot-dir>
const { chromium } = require("playwright"), { execFileSync } = require("node:child_process"), fs = require("node:fs"), path = require("node:path");
const ExcelJS = require(path.join(__dirname, "../../node_modules/exceljs"));
let APP = process.env.APP_URL; const API = process.env.API_URL, KEY = process.env.ANON_KEY, dir = process.argv[2], PW = process.env.TEST_PASSWORD;
const TEST = "lrtwncgxqtblagfttqgo.supabase.co"; if (new URL(API).host !== TEST) { console.error("Refusing: not the Test project"); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const hosts = new Set();
const api = async (path, tok, method = "GET", body) => { const x = await fetch(API + path, { method, headers: { apikey: KEY, "content-type": "application/json", prefer: "return=representation", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const s = await x.text(); let j; try { j = JSON.parse(s); } catch { j = s; } return { ok: x.ok, status: x.status, j }; };
const login = async (n) => (await api("/auth/v1/token?grant_type=password", null, "POST", { email: `test.${n}@example.invalid`, password: PW })).j.access_token;
const out = []; const rec = (id, d, ok, detail = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(4)} ${d}${detail ? "  [" + detail + "]" : ""}`); };
const ONLY = process.env.ONLY?.split(","); // e.g. ONLY=U1,U15 re-runs one check
const step = async (id, d, fn) => { if (ONLY && !ONLY.includes(id)) return; try { const r = await fn(); if (Array.isArray(r)) rec(id, d, r[0], r[1]); else rec(id, d, !!r); } catch (e) { rec(id, d, false, String(e.message).replace(/\s+/g, " ").slice(0, 260)); } };
const errors = [];
async function session(b, email, opt = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], ...opt });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on("request", (q) => { const x = new URL(q.url()).host; if (/supabase/.test(x)) hosts.add(x); }); p.on("websocket", (w) => { const x = new URL(w.url()).host; if (/supabase/.test(x)) hosts.add(x); }); if (process.env.SHARE_URL) await p.goto(process.env.SHARE_URL); p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto(APP + "/login"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password").fill(PW);
  await p.getByRole("button", { name: /sign in|log in|login/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); return p;
}
const rows = (p) => p.locator("tbody tr"), row = (p, t) => rows(p).filter({ hasText: t }).first();
const list = async (p, qs = "") => { await p.goto(APP + "/issues" + qs); await p.getByText(/Showing|No matching/).first().waitFor(); await p.waitForTimeout(1500); };
const total = async (p) => Number((await p.locator("nav[aria-label='Table pagination']").innerText()).match(/of\s+([\d,]+)/)?.[1] ?? 0);
const shot = (p, n, o = {}) => p.screenshot({ path: `${dir}/${n}.png`, ...o });
const f = (p, k) => p.locator(`[data-field-key=${k}]`).locator("input,textarea,select").first();
const openAll = async (p) => { const c = p.locator("button[aria-expanded=false][id$='-trigger']"); while (await c.count()) await c.first().click(); };
const put = async (p, k, v) => { await openAll(p); await f(p, k).fill(v); await openAll(p); await f(p, k).press("Tab"); };
const ticks = (p) => p.getByRole("alert").locator("input[type=checkbox]");
const agree = async (p) => { await ticks(p).first().waitFor(); for (const c of await ticks(p).all()) await c.check(); };
const save = async (p, name, confirm = false) => { await p.getByRole("button", { name }).click(); if (confirm) { await agree(p); await p.getByRole("button", { name }).click(); } await p.getByText(/Issue (created|updated)/).first().waitFor(); };
const search = async (p, t) => { await p.getByLabel("Search", { exact: true }).first().fill(t); await p.waitForTimeout(2500); };
(async () => {
  const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } } : {}); const I = process.env.P1_IMEI, P = APP, S = Date.now().toString().slice(-6);
  const ka = await login("admin"), k1 = await login("tech1"); const get = async (p, k = ka) => (await api("/rest/v1/" + p, k)).j;
  const all = async () => { const r = []; for (const x of ["device_status", "hardware", "storage", "replacements"]) r.push(...(await get(`${x}?select=*&order=id`)).map((y) => x + JSON.stringify(y))); return r; };
  let t, a, before;
  await step("N1", "No creator: a technician is told only an Admin can edit", async () => { t = await session(b, "test.tech1@example.invalid"); await list(t); await search(t, I); await rows(t).first().getByRole("button", { name: "Edit" }).click(); await t.getByText("its creator was not recorded").waitFor(); await shot(t, "8-admin-only"); return true; });
  await step("N2", "No creator: the Admin edits it, and the creator stays empty", async () => { a = await session(b, "test.admin@example.invalid"); await list(a); await search(a, I); await rows(a).first().getByRole("button", { name: "Edit" }).click(); await openAll(a); await put(a, "powerOnHours", "4321"); await save(a, "Save changes"); const v = (await get(`issues?select=created_by,storage(power_on_hours),device!inner(imei)&device.imei=eq.${I}&issue_type=eq.Jordan`))[0]; return [v.created_by === null && [].concat(v.storage)[0].power_on_hours === 4321, JSON.stringify(v.storage)]; });
  const V = (await get(`device?select=vehicles(vehicle_number)&imei=eq.${I}`))[0].vehicles.vehicle_number;
  delete process.env.SHARE_URL; APP = process.env.OLD_URL; before = await all();
  await step("O1", "Earlier app: adds a visit on hosted Test, and every earlier reading is unchanged", async () => { t = await session(b, "test.tech1@example.invalid"); await list(t); await t.getByRole("button", { name: "Add issue" }).click(); await put(t, "vehicleNumber", V); await put(t, "imei", I); await openAll(t); await put(t, "issueType", "Old app"); await put(t, "powerOnHours", "555"); await save(t, "Create record"); const n = new Set(await all()); return [before.every((x) => n.has(x)) && n.size === before.length + 4, `${before.length} compared, ${n.size - before.length} added`]; });
  await step("O2", "Earlier app: editing the newest visit leaves the others unchanged", async () => { await list(t); await search(t, I); await rows(t).first().getByRole("button", { name: "Edit" }).click(); await openAll(t); await put(t, "lifetime", "55"); await save(t, "Save changes"); const n = new Set(await all()); return before.every((x) => n.has(x)); });
  const refused = async (x) => { const s = (await all()).join(); await t.getByRole("button", { name: x }).click(); const m = await t.getByText(/^(CONFIRM:|VALIDATION:)?.*(Please confirm|do not belong)/).first().innerText({ timeout: 8000 }).catch(() => ""); await t.waitForTimeout(2000); return [(await all()).join() === s && !!m, m?.slice(0, 90)]; };
  await step("O3", "Earlier app: editing an older visit is refused, nothing changes", async () => { await list(t); await search(t, I); await rows(t).last().getByRole("button", { name: "Edit" }).click(); await openAll(t); await put(t, "lifetime", "66"); return refused("Save changes"); });
  await step("O4", "Earlier app: an unknown vehicle is refused, nothing is created", async () => { await list(t); await t.getByRole("button", { name: "Add issue" }).click(); await put(t, "vehicleNumber", "TEST-P1-NOT-THERE"); await put(t, "imei", I); await openAll(t); await put(t, "issueType", "X"); return refused("Create record"); });
  APP = process.env.V2_URL; const N = "TEST-V2-IMEI-" + S, settle = (p) => p.waitForTimeout(3000); let id, old2 = JSON.stringify(await get("visits?select=*&order=id"));
  await step("V1", "Visits V2: the list shows the sample visits", async () => { t = await session(b, "test.tech1@example.invalid"); await t.goto(APP + "/visits"); await t.getByText(/TEST-VC4-IMEI-/).first().waitFor(); await shot(t, "9-visits-v2"); return true; });
  await step("V2", "Visits V2: an unknown IMEI asks before creating the device", async () => { await t.goto(APP + "/visits/new"); await settle(t); await t.getByLabel("Device IMEI *").fill(N); await t.getByRole("radio", { name: "No" }).check(); await t.getByLabel("Vehicle number").fill("TEST-V2-VEH-" + S); await t.getByLabel("General note").fill("TEST hosted check"); await t.getByRole("button", { name: "Save" }).click(); const d = t.getByRole("dialog", { name: "Create new device" }); await d.waitFor(); const n = (await get(`mnvr_devices?select=id&imei=eq.${N}`)).length; await d.getByRole("button", { name: "Create New Device" }).click(); await t.waitForURL(/\/visits\/[0-9a-f-]{36}$/); id = t.url().match(/[0-9a-f-]{36}$/)[0]; return n === 0; });
  await step("V3", "Visits V2: the visit is saved, and its technician can edit it", async () => { await settle(t); await t.getByRole("button", { name: "Edit" }).click(); await t.getByLabel("General note").fill("TEST hosted check (edited)"); await t.getByRole("button", { name: "Save" }).click(); await t.getByText("Saved. Status and timers are unchanged.").waitFor(); const v = (await get(`visits?select=general_note,status&id=eq.${id}`))[0]; return [v.general_note.endsWith("(edited)") && v.status === "resolved", v.status]; });
  await step("V4", "Visits V2: another technician gets no Edit button", async () => { const t2 = await session(b, "test.tech2@example.invalid"); await t2.goto(APP + "/visits/" + id); await t2.getByText("Only the visit's technician or an Admin can edit it.").waitFor(); return (await t2.getByRole("button", { name: "Edit" }).count()) === 0; });
  await step("V5", "Visits V2: the Admin sees the Admin actions", async () => { a = await session(b, "test.admin@example.invalid"); await a.goto(APP + "/visits/" + id); await a.getByText("Admin actions").first().waitFor(); return true; });
  await step("V6", "Visits V2: the 11 earlier visits are unchanged", async () => { const n = await get("visits?select=*&order=id"); return [JSON.stringify(n.filter((x) => x.id !== id)) === old2, n.length + " visits now"]; });
  await step("E", "Only the Test database was used, with no page errors", async () => [errors.length === 0 && hosts.size === 1 && hosts.has(TEST), errors[0] ?? [...hosts].join()]);
  console.log(`\n${out.filter(Boolean).length}/${out.length} passed`); await b.close(); process.exit(out.every(Boolean) ? 0 : 1);
})();
