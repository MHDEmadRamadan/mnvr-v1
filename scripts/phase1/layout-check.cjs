/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// Opens every page on desktop, tablet and phone sizes and reports anything that sticks out sideways or cannot be reached.
// Usage: APP_URL TEST_PASSWORD ADMIN  node layout-check.cjs <screenshot-dir>
const { chromium } = require("playwright"), fs = require("node:fs");
const APP = process.env.APP_URL, dir = process.argv[2]; fs.mkdirSync(dir, { recursive: true });
const sizes = { phone: [390, 844], tablet: [820, 1180], desktop: [1360, 900] };
const pages = ["/issues", "/issues/recycle-bin", "/analytics/command-center", "/analytics/chronic", "/analytics/jordan", "/analytics/parts", "/analytics/employees", "/analytics/investigation", "/profile", "/admin/users"];
const probe = () => {
  const w = document.documentElement.clientWidth, bad = [], scrolls = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
  for (const e of document.querySelectorAll("button,a,input,select,textarea,h1,h2,h3,p,label")) { const r = e.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(e).visibility !== "hidden" && (r.right > w + 1 || r.left < -1) && !scrolls(e)) bad.push(`${e.tagName}:${(e.innerText || e.placeholder || e.name || "").trim().slice(0, 25)}@${Math.round(r.right)}`); }
  return { over: document.documentElement.scrollWidth - w, bad: bad.slice(0, 4) };
};
(async () => {
  const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } } : {}); let fail = 0, n = 0;
  await Promise.all(Object.entries(sizes).map(async ([size, [width, height]]) => {
    const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2 }), p = await c.newPage(); p.setDefaultTimeout(15000);
    const check = async (name) => { await p.waitForTimeout(900); const r = await p.evaluate(probe), ok = r.over <= 1 && !r.bad.length; n++; if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${size.padEnd(8)} ${name}${ok ? "" : `  over=${r.over} ${r.bad.join(" ; ")}`}`); await p.screenshot({ path: `${dir}/${size}-${name.replace(/\W+/g, "-")}.png` }); };
    await p.goto(APP + "/login"); await check("login"); await p.getByLabel("Email").fill(process.env.ADMIN); await p.getByLabel("Password").fill(process.env.TEST_PASSWORD); await p.getByRole("button", { name: /sign in|log in|login/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login"));
    for (const x of pages) { await p.goto(APP + x); await p.waitForLoadState("networkidle").catch(() => {}); await check(x.slice(1)); }
    await p.goto(APP + "/issues"); await p.getByText(/Showing|No matching/).first().waitFor();
    if (size === "phone") { await p.getByRole("button", { name: "Open menu" }).click(); await check("menu-open"); await p.getByRole("link", { name: "Profile" }).click(); await p.waitForURL(/profile/); await check("menu-closed-after-choice"); await p.goto(APP + "/issues"); await p.getByText(/Showing|No matching/).first().waitFor(); }
    await p.getByRole("button", { name: size === "desktop" ? "Advanced Filters" : /^Filters/ }).click(); await check("advanced-filters"); await p.goto(APP + "/issues"); await p.getByText(/Showing|No matching/).first().waitFor();
    await p.evaluate(() => { document.querySelector("main").style.minHeight = "3000px"; scrollTo(0, 1500); }); await p.waitForTimeout(300); const top = await p.evaluate(() => [...document.querySelectorAll("aside,header")].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "sticky").slice(0, 1)[0].getBoundingClientRect().top); n++; if (top) fail++; console.log(`${top ? "FAIL" : "PASS"}  ${size.padEnd(8)} the menu stays in place while the page scrolls${top ? ` top=${top}` : ""}`); await p.evaluate(() => scrollTo(0, 0));
    await p.getByRole("button", { name: "View" }).first().click(); await check("details"); { const gap = await p.evaluate(() => { const r = document.querySelector("[role=dialog]").getBoundingClientRect(); return Math.round(r.top + innerHeight - r.bottom); }); n++; if (gap) fail++; console.log(`${gap ? "FAIL" : "PASS"}  ${size.padEnd(8)} the details panel fills the window height${gap ? ` gap=${gap}` : ""}`); } await p.keyboard.press("Escape"); await p.goto(APP + "/issues"); await p.getByText(/Showing|No matching/).first().waitFor();
    await p.getByRole("button", { name: "Add issue" }).click(); const t = p.locator("button[aria-expanded=false][id$='-trigger']"); await check("add-form"); while (await t.count()) await t.first().click(); await p.getByRole("button", { name: "Create record" }).click(); await check("add-form-errors");
  }));
  console.log(`\n${n - fail}/${n} passed`); await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(String(e).slice(0, 600)); process.exit(2); });
