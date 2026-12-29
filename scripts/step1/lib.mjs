// Shared helpers for the Step 1 local baseline. LOCAL ONLY: refuses any non-local address.
import { execFileSync } from "node:child_process";
export const URL_ = process.env.API_URL, ANON = process.env.ANON_KEY, SERVICE = process.env.SERVICE_ROLE_KEY, DB = process.env.DB_URL;
for (const u of [URL_, DB, process.env.APP_URL].filter(Boolean)) {
  if (!["127.0.0.1", "localhost"].includes(new URL(u).hostname)) { console.error("Refusing non-local host " + u); process.exit(2); }
}
if (!URL_ || !ANON || !SERVICE || !DB) { console.error("Missing API_URL, ANON_KEY, SERVICE_ROLE_KEY or DB_URL"); process.exit(2); }
export const PW = "Test-Password-1!";
export const EMAILS = { tech1: "test.tech1@example.invalid", tech2: "test.tech2@example.invalid", admin: "test.admin@example.invalid" };
export async function http(method, path, { token, key = ANON, body, base = URL_ } = {}) {
  const r = await fetch(base + path, { method, headers: { apikey: key, "content-type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let json; try { json = t ? JSON.parse(t) : null; } catch { json = t; }
  return { status: r.status, json };
}
export async function login(who) {
  const r = await http("POST", "/auth/v1/token?grant_type=password", { body: { email: EMAILS[who], password: PW } });
  if (r.status !== 200) throw new Error("login " + who + " " + JSON.stringify(r.json));
  return { id: r.json.user.id, token: r.json.access_token };
}
export const rpc = (u, fn, body) => http("POST", "/rest/v1/rpc/" + fn, { token: u.token, body });
export const sql = (q) => execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-At", "-c", q], { encoding: "utf8" }).trim();
/** Local superuser, triggers off: only used to age invented rows and give them fixed ids. */
export const sqlNoTriggers = (q) => { const u = new URL(DB); u.username = "supabase_admin";
  return execFileSync("psql", [u.href, "-v", "ON_ERROR_STOP=1", "-At", "-c", "begin; set local session_replication_role=replica; " + q + "; commit;"], { encoding: "utf8" }).trim(); };
