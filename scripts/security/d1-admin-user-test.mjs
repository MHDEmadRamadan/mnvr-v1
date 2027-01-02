#!/usr/bin/env node
/**
 * D-1 security tests: admin user-management writes through admin-verified
 * database functions, with the real admin recorded in the audit log.
 *
 * Part 1 calls the database functions directly through PostgREST.
 * Part 2 calls the Next.js API routes (/api/admin/users…) end to end.
 *
 * SAFETY: refuses to run unless SUPABASE_URL and APP_URL are localhost.
 * Creates test users (test.*@example.invalid / d1.*@example.invalid).
 *
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=… SERVICE_ROLE_KEY=… \
 *   APP_URL=http://localhost:3000 node scripts/security/d1-admin-user-test.mjs [--json out.json]
 */

const URL_ = process.env.SUPABASE_URL ?? process.env.API_URL;
const ANON = process.env.ANON_KEY;
const SERVICE = process.env.SERVICE_ROLE_KEY;
const APP = process.env.APP_URL ?? "http://localhost:3000";
if (!URL_ || !ANON || !SERVICE) {
  console.error("Missing SUPABASE_URL/API_URL, ANON_KEY or SERVICE_ROLE_KEY");
  process.exit(2);
}
for (const u of [URL_, APP]) {
  const host = new URL(u).hostname;
  if (!["127.0.0.1", "localhost"].includes(host)) {
    console.error(`Refusing to run against non-local host ${host}`);
    process.exit(2);
  }
}

const PASSWORD = "Test-Password-1!";
const results = [];
const RUN = Date.now().toString(36);

async function http(method, path, { token, key = ANON, body, prefer, base = URL_ } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (base === URL_) headers.apikey = key;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}
const app = (method, path, opts = {}) => http(method, path, { ...opts, base: APP });
const SVC = { key: SERVICE, token: SERVICE };

async function login(email, password = PASSWORD) {
  return http("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
}

async function ensureUser(email, role) {
  await http("POST", "/auth/v1/admin/users", {
    ...SVC,
    body: { email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: email.split("@")[0] } },
  });
  const l = await login(email);
  if (l.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(l.json)}`);
  const id = l.json.user.id;
  const r = await http("PATCH", `/rest/v1/profiles?id=eq.${id}`, { ...SVC, body: { role, disabled_at: null }, prefer: "return=minimal" });
  if (r.status >= 300) throw new Error(`setup: could not set role for ${email}`);
  const l2 = await login(email);
  return { id, email, token: l2.json.access_token };
}

function denied(r) {
  if ([401, 403, 404].includes(r.status)) return true;
  const code = r.json && typeof r.json === "object" ? r.json.code : undefined;
  const msg = r.json && typeof r.json === "object" ? String(r.json.message ?? r.json.error ?? "") : "";
  return code === "42501" || /FORBIDDEN|AUTH:|permission denied|Forbidden/i.test(msg);
}

async function test(id, area, description, expected, fn) {
  let outcome; let detail = "";
  try {
    const r = await fn();
    outcome = r.ok ? "allowed" : "denied";
    detail = r.detail ?? "";
  } catch (e) {
    outcome = "error"; detail = String(e.message ?? e);
  }
  const pass = outcome === expected;
  results.push({ id, area, description, expected, outcome, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${id.padEnd(5)} ${area.padEnd(18)} expected=${expected.padEnd(7)} got=${outcome.padEnd(7)} ${description}${detail ? `  [${detail}]` : ""}`);
}
const ok = (r, extra) => ({
  ok: !denied(r) && r.status < 300,
  detail: `${r.status}${extra ? " " + extra : ""}${r.json?.code ? " " + r.json.code : ""}${r.json?.error ? " " + String(r.json.error).slice(0, 60) : ""}`,
});
const rpc = (fn, body, opts) => http("POST", `/rest/v1/rpc/${fn}`, { ...opts, body });

(async () => {
  const admin = await ensureUser("test.admin@example.invalid", "admin");
  const tech = await ensureUser("test.tech1@example.invalid", "user");
  const victim = await ensureUser(`d1.victim.${RUN}@example.invalid`, "user");
  const auditFor = async (filter) => {
    const r = await http("GET", `/rest/v1/audit_log?${filter}&order=occurred_at.asc`, { token: admin.token });
    if (r.status !== 200) throw new Error(`audit read failed ${r.status}`);
    return r.json;
  };
  const profile = async (id) => (await http("GET", `/rest/v1/profiles?id=eq.${id}&select=*`, SVC)).json[0];

  // ---------------- Part 1: database functions ----------------
  await test("F1", "db function", "anonymous calls admin_update_user", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: victim.id, p_role: "admin" })));
  await test("F2", "db function", "technician promotes self via admin_update_user", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: tech.id, p_role: "admin" }, { token: tech.token })));
  await test("F3", "db function", "technician disables another user via admin_update_user", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: victim.id, p_disabled: true }, { token: tech.token })));
  await test("F4", "db function", "technician calls admin_create_user_profile", "denied", async () =>
    ok(await rpc("admin_create_user_profile", { p_user_id: tech.id, p_full_name: "x", p_role: "admin" }, { token: tech.token })));
  await test("F5", "db function", "technician calls admin_record_password_reset", "denied", async () =>
    ok(await rpc("admin_record_password_reset", { p_user_id: victim.id }, { token: tech.token })));
  await test("F6", "db function", "technician calls admin_require_active_admin", "denied", async () =>
    ok(await rpc("admin_require_active_admin", {}, { token: tech.token })));
  await test("F7", "db function", "service role calls admin_update_user (no grant, no identity)", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: victim.id, p_role: "admin" }, SVC)));
  await test("F8", "db function", "technician's rejected calls changed nothing", "allowed", async () => {
    const t = await profile(tech.id); const v = await profile(victim.id);
    return { ok: t.role === "user" && v.role === "user" && v.disabled_at === null, detail: `tech=${t.role} victim=${v.role}/${v.disabled_at}` };
  });

  // Disabled admin with a still-valid token
  const admin2 = await ensureUser(`d1.admin2.${RUN}@example.invalid`, "admin");
  await http("PATCH", `/rest/v1/profiles?id=eq.${admin2.id}`, { ...SVC, body: { disabled_at: new Date().toISOString() }, prefer: "return=minimal" });
  await test("F9", "db function", "disabled admin (token still valid) calls admin_update_user", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: victim.id, p_role: "admin" }, { token: admin2.token })));
  // Demoted admin with a still-valid token
  const admin3 = await ensureUser(`d1.admin3.${RUN}@example.invalid`, "admin");
  await http("PATCH", `/rest/v1/profiles?id=eq.${admin3.id}`, { ...SVC, body: { role: "user" }, prefer: "return=minimal" });
  await test("F10", "db function", "demoted admin (token still says admin session) calls admin_update_user", "denied", async () =>
    ok(await rpc("admin_update_user", { p_user_id: victim.id, p_disabled: true }, { token: admin3.token })));

  await test("F11", "db function", "admin sets an invalid role", "denied", async () => {
    const r = await rpc("admin_update_user", { p_user_id: victim.id, p_role: "superuser" }, { token: admin.token });
    return { ok: r.status < 300, detail: `${r.status} ${String(r.json?.message ?? "").slice(0, 50)}` };
  });
  await test("F12", "db function", "admin updates a non-existent user", "denied", async () => {
    const r = await rpc("admin_update_user", { p_user_id: crypto.randomUUID(), p_full_name: "x" }, { token: admin.token });
    return { ok: r.status < 300, detail: `${r.status} ${String(r.json?.message ?? "").slice(0, 50)}` };
  });
  await test("F13", "db function", "admin renames a user directly; audit records the admin", "allowed", async () => {
    const r = await rpc("admin_update_user", { p_user_id: victim.id, p_full_name: `Victim ${RUN}` }, { token: admin.token });
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${victim.id}&action=eq.UPDATE&actor_id=eq.${admin.id}`);
    const last = rows.at(-1);
    return { ok: r.status === 200 && !!last && last.actor_is_admin === true && last.actor_role === "authenticated" && last.new_values.full_name === `Victim ${RUN}`, detail: `${r.status} rows=${rows.length}` };
  });

  // ---------------- Part 2: API routes end to end ----------------
  const routesStartedAt = new Date().toISOString(); // all setup writes happen before this
  const newEmail = `d1.created.${RUN}@example.invalid`;
  let createdId;
  await test("R1", "route create", "no token: create user", "denied", async () =>
    ok(await app("POST", "/api/admin/users", { body: { email: `d1.x.${RUN}@example.invalid`, password: PASSWORD, fullName: "x", role: "user" } })));
  await test("R2", "route create", "technician creates a user", "denied", async () =>
    ok(await app("POST", "/api/admin/users", { token: tech.token, body: { email: `d1.y.${RUN}@example.invalid`, password: PASSWORD, fullName: "y", role: "admin" } })));
  await test("R3", "route create", "admin creates a user with role admin; audit records the admin", "allowed", async () => {
    const r = await app("POST", "/api/admin/users", { token: admin.token, body: { email: newEmail, password: PASSWORD, fullName: "Created User", role: "admin" } });
    createdId = r.json?.user?.id;
    if (!createdId) return { ok: false, detail: `${r.status} ${JSON.stringify(r.json).slice(0, 80)}` };
    const p = await profile(createdId);
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${createdId}`);
    const upd = rows.find((x) => x.action === "UPDATE" && x.actor_id === admin.id && x.actor_is_admin === true && x.new_values?.role === "admin");
    const svc = rows.filter((x) => x.actor_role === "service_role");
    return { ok: r.status === 200 && p.role === "admin" && p.full_name === "Created User" && p.email === newEmail && !!upd && svc.length === 0, detail: `${r.status} audit=${rows.map((x) => `${x.action}:${x.actor_id === admin.id ? "admin" : x.actor_id ?? "none"}`).join(",")}` };
  });
  await test("R4", "route create", "the new user can sign in", "allowed", async () => {
    const l = await login(newEmail); return { ok: l.status === 200, detail: `${l.status}` };
  });

  await test("R5", "route update", "technician changes a user's role", "denied", async () =>
    ok(await app("PATCH", `/api/admin/users/${victim.id}`, { token: tech.token, body: { role: "admin" } })));
  await test("R6", "route update", "disabled admin changes a user's role", "denied", async () =>
    ok(await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin2.token, body: { role: "admin" } })));
  await test("R7", "route update", "admin changes role; version bumped; sessions revoked; audit = admin", "allowed", async () => {
    const before = await profile(victim.id);
    const r = await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { role: "admin", fullName: "Promoted" } });
    const after = await profile(victim.id);
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${victim.id}&action=eq.UPDATE`);
    const last = rows.at(-1);
    return {
      ok: r.status === 200 && r.json.sessionsInvalidated === true && after.role === "admin" && after.full_name === "Promoted"
        && Number(after.permissions_version) > Number(before.permissions_version)
        && last?.actor_id === admin.id && last?.actor_is_admin === true && last?.changed_fields.includes("role"),
      detail: `${r.status} v${before.permissions_version}->v${after.permissions_version} actor=${last?.actor_id === admin.id ? "admin" : last?.actor_role}`,
    };
  });
  await test("R8", "route update", "admin disables a user; user can no longer sign in; audit = admin", "allowed", async () => {
    const r = await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { disabled: true } });
    const p = await profile(victim.id);
    const l = await login(victim.email);
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${victim.id}&action=eq.UPDATE`);
    const last = rows.at(-1);
    return { ok: r.status === 200 && !!p.disabled_at && l.status >= 400 && last?.actor_id === admin.id && last?.changed_fields.includes("disabled_at"), detail: `${r.status} login=${l.status}` };
  });
  await test("R9", "route update", "admin re-enables the user; user can sign in again; audit = admin", "allowed", async () => {
    const r = await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { disabled: false } });
    const p = await profile(victim.id);
    const l = await login(victim.email);
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${victim.id}&action=eq.UPDATE`);
    const last = rows.at(-1);
    return { ok: r.status === 200 && p.disabled_at === null && l.status === 200 && last?.actor_id === admin.id, detail: `${r.status} login=${l.status}` };
  });
  await test("R10", "route update", "admin updates a non-existent user", "denied", async () => {
    const r = await app("PATCH", `/api/admin/users/${crypto.randomUUID()}`, { token: admin.token, body: { fullName: "x" } });
    return { ok: r.status < 300, detail: `${r.status} ${r.json?.error ?? ""}` };
  });

  const NEWPW = "Another-Password-2!";
  await test("R11", "route reset", "technician resets another user's password", "denied", async () => {
    const r = await app("POST", `/api/admin/users/${victim.id}/reset-password`, { token: tech.token, body: { password: NEWPW } });
    const still = await login(victim.email);
    return { ok: r.status < 300 || still.status !== 200, detail: `${r.status} old-password-login=${still.status}` };
  });
  await test("R12", "route reset", "admin resets a password; old fails, new works; audit = admin", "allowed", async () => {
    const before = await profile(victim.id);
    const r = await app("POST", `/api/admin/users/${victim.id}/reset-password`, { token: admin.token, body: { password: NEWPW } });
    const after = await profile(victim.id);
    const oldL = await login(victim.email);
    const newL = await login(victim.email, NEWPW);
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${victim.id}&action=eq.UPDATE`);
    const last = rows.at(-1);
    return {
      ok: r.status === 200 && oldL.status >= 400 && newL.status === 200 && Number(after.permissions_version) === Number(before.permissions_version) + 1
        && last?.actor_id === admin.id && last?.actor_is_admin === true && last?.changed_fields.includes("permissions_version"),
      detail: `${r.status} old=${oldL.status} new=${newL.status} v${before.permissions_version}->v${after.permissions_version}`,
    };
  });
  await test("R13", "route reset", "admin resets password of a non-existent user", "denied", async () => {
    const r = await app("POST", `/api/admin/users/${crypto.randomUUID()}/reset-password`, { token: admin.token, body: { password: NEWPW } });
    return { ok: r.status < 300, detail: `${r.status} ${r.json?.error ?? ""}` };
  });
  await test("R14", "audit", "no service_role profile change was logged for the users these routes changed", "allowed", async () => {
    const rows = await auditFor(`table_name=eq.profiles&record_id=in.(${victim.id},${createdId})&actor_role=eq.service_role&occurred_at=gte.${encodeURIComponent(routesStartedAt)}`);
    return { ok: rows.length === 0, detail: `service_role rows=${rows.length}` };
  });
  await test("R15", "route list", "technician lists users through the admin route", "denied", async () =>
    ok(await app("GET", "/api/admin/users", { token: tech.token })));
  await test("R16", "route list", "admin lists users (unchanged read path)", "allowed", async () => {
    const r = await app("GET", "/api/admin/users", { token: admin.token });
    return { ok: r.status === 200 && Array.isArray(r.json?.users) && r.json.users.some((u) => u.id === createdId), detail: `${r.status} users=${r.json?.users?.length}` };
  });

  await test("R17", "route update", "admin sends disabled: null for a disabled user (must not lift the sign-in ban)", "denied", async () => {
    await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { disabled: true } });
    const r = await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { fullName: "x", disabled: null } });
    const l = await login(victim.email, NEWPW);
    const p = await profile(victim.id);
    return { ok: r.status < 300 || l.status === 200 || p.disabled_at === null, detail: `${r.status} login=${l.status}` };
  });
  await test("R18", "route update", "disabling an already disabled user still ends their sessions (retry after a failure)", "allowed", async () => {
    const r = await app("PATCH", `/api/admin/users/${victim.id}`, { token: admin.token, body: { disabled: true } });
    return { ok: r.status === 200 && r.json?.sessionsInvalidated === true, detail: `${r.status} revoked=${r.json?.sessionsInvalidated}` };
  });
  await test("R19", "profiles", "a disabled user with a live token changes their own display name", "denied", async () => {
    const before = await profile(tech.id);
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech.id}`, { ...SVC, body: { disabled_at: new Date().toISOString() }, prefer: "return=minimal" });
    const r = await http("PATCH", `/rest/v1/profiles?id=eq.${tech.id}`, { token: tech.token, body: { full_name: `renamed ${RUN}` }, prefer: "return=minimal" });
    const after = await profile(tech.id);
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech.id}`, { ...SVC, body: { disabled_at: null }, prefer: "return=minimal" });
    return { ok: after.full_name !== before.full_name, detail: `${r.status}` };
  });
  await test("R20", "profiles", "an active user changes their own display name", "allowed", async () => {
    const before = await profile(tech.id);
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech.id}`, { token: tech.token, body: { full_name: `renamed ${RUN}` }, prefer: "return=minimal" });
    const after = await profile(tech.id);
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech.id}`, { ...SVC, body: { full_name: before.full_name }, prefer: "return=minimal" });
    return { ok: after.full_name === `renamed ${RUN}`, detail: "" };
  });

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx > 0) {
    const fs = await import("node:fs");
    fs.writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  }
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
