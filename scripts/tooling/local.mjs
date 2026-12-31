// Runs one of the project's own tools with the addresses and keys of the LOCAL Supabase.
// These values win over .env.local, so a test build can never point at a hosted project.
// Usage: node scripts/tooling/local.mjs <next|playwright|node|visual> [arguments]
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { APP_URL, localEnv, ROOT } from "./local-env.mjs";

const [tool, ...args] = process.argv.slice(2);
const env = { ...process.env, ...localEnv(), NEXT_TELEMETRY_DISABLED: "1" };
const run = (command, list) => process.exit(spawnSync(command, list, { cwd: ROOT, stdio: "inherit", env }).status ?? 1);

if (tool === "node") run(process.execPath, args);
if (tool === "next") run(process.execPath, ["node_modules/next/dist/bin/next", ...args]);
if (tool === "playwright") run(process.execPath, ["node_modules/@playwright/test/cli.js", ...args]);
if (tool === "visual") {
  // The pictures are taken inside Playwright's own Docker image, so every computer draws the same fonts.
  const { version } = createRequire(import.meta.url)("@playwright/test/package.json");
  mkdirSync(`${ROOT}/test-results`, { recursive: true });
  const pass = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "TEST_PASSWORD", "APP_URL", "CI"].flatMap((k) => ["-e", k]);
  // On Linux, files the container writes should belong to the person running it, not to root.
  const user = process.platform === "linux" && process.getuid() !== 0 ? ["--user", `${process.getuid()}:${process.getgid()}`, "-e", "HOME=/tmp"] : [];
  run("docker", ["run", "--rm", ...user, "--init", "--ipc=host", "--network=host", "-v", `${ROOT}:/work`, "-w", "/work", ...pass, `mcr.microsoft.com/playwright:v${version}-noble`,
    "node", "node_modules/@playwright/test/cli.js", "test", "--project=visual-desktop", "--project=visual-phone", ...args]);
}
console.error(`Unknown tool "${tool}". The app address for tests is ${APP_URL}.`);
process.exit(2);
