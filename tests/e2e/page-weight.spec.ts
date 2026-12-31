import { ADMIN, expect, open, test } from "./pages";

// JavaScript a browser downloads (compressed) for one page. The limits sit about 15% above what was measured
// when this check was added. If one fails, look at `npm run analyze` before raising the limit.
const LIMITS_KB: Record<string, number> = { "/login": 240, "/issues": 380, "/analytics/command-center": 415 };

test.use(ADMIN);
for (const [path, limit] of Object.entries(LIMITS_KB)) {
  test(`${path} stays under ${limit} KB of JavaScript`, async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const scripts = new Set<string>();
    let bytes = 0;
    cdp.on("Network.responseReceived", (e) => { if (e.type === "Script") scripts.add(e.requestId); });
    cdp.on("Network.loadingFinished", (e) => { if (scripts.has(e.requestId)) bytes += e.encodedDataLength; });
    if (path === "/login") { await page.context().clearCookies(); await page.addInitScript(() => localStorage.clear()); await page.goto(path); await page.waitForLoadState("networkidle"); }
    else await open(page, path);
    const kb = Math.round(bytes / 1024);
    test.info().annotations.push({ type: "JavaScript", description: `${kb} KB` });
    console.log(`${path}: ${kb} KB`);
    expect(kb).toBeGreaterThan(0);
    expect(kb).toBeLessThanOrEqual(limit);
  });
}
