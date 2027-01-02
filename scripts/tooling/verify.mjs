// Runs the project's checks in order, keeps going after a failure, and prints one table at the end.
//   npm run verify          quick checks, no database needed (about a minute)
//   npm run verify:full     everything, including a fresh LOCAL database and the browser (about ten minutes)
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { localEnv, ROOT } from "./local-env.mjs";

const full = process.argv.includes("--full");
const logs = `${ROOT}/test-results/verify`;
mkdirSync(logs, { recursive: true });
const rows = [];

function run(name, command, extra = {}) {
  const started = Date.now();
  return new Promise((done) => {
    const log = createWriteStream(`${logs}/${name.replace(/\W+/g, "-")}.log`);
    const child = spawn(command, { cwd: ROOT, shell: true, env: { ...process.env, ...extra, FORCE_COLOR: "0", NO_COLOR: "1" } });
    let text = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { text += d; log.write(d); });
    child.on("close", (code) => {
      log.end();
      // Some of the older suites print FAIL lines but still end with code 0.
      const ok = code === 0 && !/^\s*(FAIL|✗)\b/m.test(text);
      const total = text.match(/^\s*(\d+\/\d+ passed|\d+ passed.*|(?:# |ℹ )pass \d+|passed[:=] ?\d+.*)$/im)?.[0].trim() ?? "";
      rows.push([ok ? "PASS" : "FAIL", name, `${Math.round((Date.now() - started) / 1000)} s`, total]);
      console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${total}`);
      if (!ok && process.env.CI) {
        // The logs of a GitHub run are a separate download, so show the reason here too.
        const lines = text.split("\n");
        const wrong = lines.filter((l) => /^\s*(FAIL|✗|✘|not ok|Error)/.test(l)).slice(0, 20);
        console.log([...wrong, "...", ...lines.slice(-40)].map((l) => `    ${l}`).join("\n"));
      }
      done(ok);
    });
  });
}
const together = (...jobs) => Promise.all(jobs.map((j) => run(...j)));

await together(["lint", "npm run lint"], ["types", "npm run typecheck"], ["unit tests", "npm test"]);
await together(["unused files and packages", "npm run check:unused"], ["migration files", "npm run db:check"], ["known vulnerabilities", "npm run security:deps"]);

if (full) {
  const env = localEnv();
  const suite = (name, file) => [name, `node ${file}`, env];
  const ready = await run("fresh database", "npm run db:fresh");
  const built = ready && (await run("build", "npm run build:local"));
  if (built) {
    await run("database lint and advice", "npm run db:lint");
    await run("access rules in SQL", "npm run security:sql");
    await run("browser: roles, accessibility, page weight", "npm run e2e:run");
    await run("browser: pictures", "npm run e2e:visual:run");
    // From here on the suites write records, so they run one after another and after everything that counts records.
    const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", new URL(env.APP_URL).port], { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore" });
    try {
      for (let i = 0; i < 60; i++) { if (await fetch(`${env.APP_URL}/login`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }
      await run("browser: every workflow", `node scripts/phase1/ui-test.cjs test-results/verify/workflows`, env);
      await run("browser: layout on three sizes", `node scripts/phase1/layout-check.cjs test-results/verify/layout`, env);
      // The workflow suite changes the older records that the rules suite looks at, so that one starts from a fresh database.
      await run("fresh database for the rules", "npm run db:fresh");
      await run(...suite("maintenance rules", "scripts/phase1/rules-test.mjs"));
      await run(...suite("security stage 1", "scripts/security/stage1-security-test.mjs"));
      await run(...suite("security stage 2", "scripts/security/stage2-security-test.mjs"));
      await run(...suite("admin user management", "scripts/security/d1-admin-user-test.mjs"));
    } finally { app.kill(); }
    // Adds records, so it comes after everything that counts them. Starts the app itself.
    await run("fresh database for the lifecycle", "npm run db:fresh");
    await run("browser: visit lifecycle", "npm run e2e:lifecycle");
  }
}

console.log("\n" + rows.map((r) => `${r[0]}  ${r[1].padEnd(44)} ${r[2].padStart(6)}  ${r[3]}`).join("\n"));
const failed = rows.filter((r) => r[0] === "FAIL").length;
console.log(`\n${rows.length - failed} of ${rows.length} checks passed. Logs: test-results/verify`);
process.exit(failed ? 1 : 0);
