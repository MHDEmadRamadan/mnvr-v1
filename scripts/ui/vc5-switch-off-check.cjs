/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script; Playwright is installed outside the project */
// VC-5: with NEXT_PUBLIC_VISITS_V2 unset, the Visits pages show a switched-off note and the sidebar has no entry. LOCAL ONLY.
const { chromium } = require('playwright');
const APP = process.env.APP_URL || 'http://localhost:3000';
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
  await p.goto(APP + '/login');
  await p.getByLabel('Email').fill('test.tech1@example.invalid'); await p.getByLabel('Password').fill('Test-Password-1!');
  await p.getByRole('button', { name: /sign in|log in|login/i }).click();
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 });
  for (const path of ['/visits', '/visits/new']) {
    await p.goto(APP + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500);
    const t = await p.innerText('body');
    const navLinks = await p.getByRole('link', { name: 'Visits (new)' }).count();
    console.log((/switched off/.test(t) && navLinks === 0 ? 'PASS' : 'FAIL') + '  OFF ' + path + ' shows the switched-off note and no sidebar entry');
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(2); });
