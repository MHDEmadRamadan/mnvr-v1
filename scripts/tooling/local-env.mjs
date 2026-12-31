// Connection values of the LOCAL Supabase stack. Never reads .env files and refuses any address that is not this machine.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const APP_PORT = process.env.E2E_PORT ?? "3100";
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
export const TEST_PASSWORD = "Test-Password-1!"; // invented accounts in the local database only
const CLI = path.join(ROOT, "node_modules/supabase/dist/supabase.js");

const isLocal = (u) => ["127.0.0.1", "localhost"].includes(new URL(u).hostname);

/** Runs the project's own pinned Supabase CLI. */
export function supabase(args, options = {}) {
  return execFileSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" },
  });
}

export function localEnv() {
  let status;
  try {
    const text = supabase(["status", "-o", "json"]);
    status = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new Error("The local Supabase is not running. Start Docker, then run: npm run db:start");
  }
  const { API_URL, DB_URL, ANON_KEY, SERVICE_ROLE_KEY } = status;
  for (const url of [API_URL, DB_URL, APP_URL]) {
    if (!url || !isLocal(url)) throw new Error(`Refusing to continue: ${url} is not on this machine`);
  }
  return {
    API_URL,
    SUPABASE_URL: API_URL,
    DB_URL,
    ANON_KEY,
    SERVICE_ROLE_KEY,
    APP_URL,
    TEST_PASSWORD,
    ADMIN: "test.admin@example.invalid",
    NEXT_PUBLIC_JIRA_BASE_URL: "https://jira.example.invalid/browse/IHD-", // so the ticket links can be tested
    NEXT_PUBLIC_SUPABASE_URL: API_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
  };
}
