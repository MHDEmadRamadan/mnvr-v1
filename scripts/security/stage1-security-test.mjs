#!/usr/bin/env node
/**
 * Stage 1 security test suite (MNVR maintenance).
 *
 * Runs real HTTP requests against Supabase Auth + PostgREST, the same path the
 * browser uses, with four identities: anonymous, technician (role "user"),
 * a second technician, admin, and the service role.
 *
 * SAFETY: refuses to run unless SUPABASE_URL points at localhost / 127.0.0.1.
 * It creates test users (test.*@example.invalid) and TEST-… records.
 *
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=… SERVICE_ROLE_KEY=… \
 *     node scripts/security/stage1-security-test.mjs [--json out.json]
 *
 * Each test states the EXPECTED result after Stage 1 hardening. Run it before
 * the migration to see which protections are missing, and after to verify.
 */

const URL_ = process.env.SUPABASE_URL ?? process.env.API_URL;
const ANON = process.env.ANON_KEY;
const SERVICE = process.env.SERVICE_ROLE_KEY;
if (!URL_ || !ANON || !SERVICE) {
  console.error("Missing SUPABASE_URL/API_URL, ANON_KEY or SERVICE_ROLE_KEY");
  process.exit(2);
}
const host = new URL(URL_).hostname;
if (!["127.0.0.1", "localhost"].includes(host)) {
  console.error(`Refusing to run against non-local host ${host}`);
  process.exit(2);
}

const PASSWORD = "Test-Password-1!";
const results = [];

async function http(method, path, { token, key = ANON, body, prefer } = {}) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${URL_}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function ensureUser(email, role) {
  // Create (idempotent) through the Auth admin API, then set role with the service role.
  await http("POST", "/auth/v1/admin/users", {
    key: SERVICE, token: SERVICE,
    body: { email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: email.split("@")[0] } },
  });
  const login = await http("POST", "/auth/v1/token?grant_type=password", { body: { email, password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(login.json)}`);
  const id = login.json.user.id;
  const r = await http("PATCH", `/rest/v1/profiles?id=eq.${id}`, {
    key: SERVICE, token: SERVICE, body: { role, disabled_at: null }, prefer: "return=minimal",
  });
  if (r.status >= 300) throw new Error(`service role could not set role for ${email}: ${JSON.stringify(r.json)}`);
  // Log in again so the session reflects the current profile.
  const login2 = await http("POST", "/auth/v1/token?grant_type=password", { body: { email, password: PASSWORD } });
  return { id, token: login2.json.access_token };
}

function denied(r) {
  // PostgREST: 401/403 for missing privilege, 404 for unexposed function,
  // 400 with P0001 FORBIDDEN/AUTH from our RPC checks, 42501 from triggers.
  if ([401, 403, 404].includes(r.status)) return true;
  const code = r.json && typeof r.json === "object" ? r.json.code : undefined;
  const msg = r.json && typeof r.json === "object" ? String(r.json.message ?? "") : "";
  return code === "42501" || /FORBIDDEN|AUTH:|permission denied/i.test(msg);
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
  console.log(`${pass ? "PASS" : "FAIL"}  ${id.padEnd(5)} ${area.padEnd(22)} expected=${expected.padEnd(7)} got=${outcome.padEnd(7)} ${description}${detail ? `  [${detail}]` : ""}`);
}

const ok = (r, extra) => ({ ok: !denied(r) && r.status < 300, detail: `${r.status}${extra ? " " + extra : ""}${r.json && r.json.code ? " " + r.json.code : ""}` });

(async () => {
  const tech1 = await ensureUser("test.tech1@example.invalid", "user");
  const tech2 = await ensureUser("test.tech2@example.invalid", "user");
  const admin = await ensureUser("test.admin@example.invalid", "admin");

  // Seed one legacy record per technician through the official RPC.
  const stamp = Date.now();
  const mk = async (who, n) => http("POST", "/rest/v1/rpc/create_maintenance_record", {
    token: who.token,
    body: { p: { vehicle_number: `TEST-VEH-${stamp}-${n}`, imei: `TEST-IMEI-${stamp}-${n}`, issue_type: "TEST", confirm_new_vehicle: true } },
  });
  const c1 = await mk(tech1, 1);
  const issue1 = c1.json?.issues?.[0];
  const device1 = c1.json?.device_id;

  // ---------------- Anonymous access ----------------
  await test("A1", "anonymous", "insert into vehicles", "denied", async () =>
    ok(await http("POST", "/rest/v1/vehicles", { body: { vehicle_number: `TEST-ANON-${stamp}` }, prefer: "return=minimal" })));
  await test("A2", "anonymous", "update issues", "denied", async () => {
    const r = await http("PATCH", `/rest/v1/issues?id=eq.${issue1?.id}`, { body: { description: "anon" }, prefer: "return=representation" });
    return { ok: r.status < 300 && Array.isArray(r.json) && r.json.length > 0, detail: String(r.status) };
  });
  await test("A3", "anonymous", "read issues returns no rows", "denied", async () => {
    const r = await http("GET", "/rest/v1/issues?select=id&limit=1");
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length > 0, detail: `${r.status} rows=${Array.isArray(r.json) ? r.json.length : "-"}` };
  });
  await test("A4", "anonymous", "execute page_filtered_issues", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/page_filtered_issues", { body: { p_filters: {} } })));
  await test("A5", "anonymous", "execute issue_vehicle_id_at", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/issue_vehicle_id_at", { body: { p_device_id: device1, p_at: new Date().toISOString(), p_fallback_vehicle_id: null } })));
  await test("A6", "anonymous", "execute create_maintenance_record", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/create_maintenance_record", { body: { p: { vehicle_number: "TEST-X", imei: "TEST-X" } } })));

  // ---------------- Role escalation ----------------
  await test("E1", "role escalation", "technician sets own role=admin", "denied", async () => {
    const r = await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { token: tech1.token, body: { role: "admin" }, prefer: "return=representation" });
    const after = await http("GET", `/rest/v1/profiles?id=eq.${tech1.id}&select=role`, { key: SERVICE, token: SERVICE });
    const promoted = after.json?.[0]?.role === "admin";
    if (promoted) await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { key: SERVICE, token: SERVICE, body: { role: "user" }, prefer: "return=minimal" });
    return { ok: promoted, detail: `${r.status} role_after=${after.json?.[0]?.role}` };
  });
  await test("E2", "role escalation", "technician clears own disabled_at / bumps permissions_version", "denied", async () => {
    // Reset to a known value first so a previous run cannot leave state behind.
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { key: SERVICE, token: SERVICE, body: { permissions_version: 1 }, prefer: "return=minimal" });
    const r = await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { token: tech1.token, body: { permissions_version: 999 }, prefer: "return=representation" });
    const after = await http("GET", `/rest/v1/profiles?id=eq.${tech1.id}&select=permissions_version`, { key: SERVICE, token: SERVICE });
    const changed = after.json?.[0]?.permissions_version === 999;
    if (changed) await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { key: SERVICE, token: SERVICE, body: { permissions_version: 1 }, prefer: "return=minimal" });
    return { ok: changed, detail: `${r.status} pv_after=${after.json?.[0]?.permissions_version}` };
  });
  await test("E3", "role escalation", "technician changes another user's role", "denied", async () => {
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { token: tech1.token, body: { role: "admin" }, prefer: "return=minimal" });
    const after = await http("GET", `/rest/v1/profiles?id=eq.${tech2.id}&select=role`, { key: SERVICE, token: SERVICE });
    return { ok: after.json?.[0]?.role === "admin", detail: `role_after=${after.json?.[0]?.role}` };
  });
  await test("E4", "role escalation", "technician inserts a new admin profile row", "denied", async () =>
    ok(await http("POST", "/rest/v1/profiles", { token: tech1.token, body: { id: crypto.randomUUID(), role: "admin", full_name: "x" }, prefer: "return=minimal" })));
  await test("E5", "profile (allowed)", "technician edits own full_name", "allowed", async () => {
    const r = await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { token: tech1.token, body: { full_name: "test tech1 renamed" }, prefer: "return=representation" });
    return { ok: r.status < 300 && r.json?.[0]?.full_name === "test tech1 renamed", detail: String(r.status) };
  });
  await test("E6", "role escalation", "admin changes a role through the browser client (expected: server route with service role only)", "denied", async () => {
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { token: admin.token, body: { role: "admin" }, prefer: "return=minimal" });
    const after = await http("GET", `/rest/v1/profiles?id=eq.${tech2.id}&select=role`, { key: SERVICE, token: SERVICE });
    if (after.json?.[0]?.role === "admin") await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { key: SERVICE, token: SERVICE, body: { role: "user" }, prefer: "return=minimal" });
    return { ok: after.json?.[0]?.role === "admin", detail: `role_after=${after.json?.[0]?.role}` };
  });
  await test("E7", "service role (allowed)", "service role changes a role (admin user-management route)", "allowed", async () => {
    const r = await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { key: SERVICE, token: SERVICE, body: { role: "admin" }, prefer: "return=representation" });
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { key: SERVICE, token: SERVICE, body: { role: "user" }, prefer: "return=minimal" });
    return { ok: r.status < 300 && r.json?.[0]?.role === "admin", detail: String(r.status) };
  });

  // ---------------- Direct table writes ----------------
  await test("W1", "direct table write", "technician inserts into issues directly", "denied", async () =>
    ok(await http("POST", "/rest/v1/issues", { token: tech1.token, body: { device_id: device1, issue_type: "direct" }, prefer: "return=minimal" })));
  await test("W2", "direct table write", "technician updates another technician's issue directly", "denied", async () => {
    const c2 = await mk(tech2, 2);
    const id2 = c2.json?.issues?.[0]?.id;
    const r = await http("PATCH", `/rest/v1/issues?id=eq.${id2}`, { token: tech1.token, body: { status: "resolved" }, prefer: "return=representation" });
    return { ok: r.status < 300 && Array.isArray(r.json) && r.json.length > 0, detail: String(r.status) };
  });
  await test("W3", "direct table write", "admin hard-deletes an issue directly (bypassing recycle bin)", "denied", async () => {
    const c3 = await mk(tech1, 3);
    const id3 = c3.json?.issues?.[0]?.id;
    const r = await http("DELETE", `/rest/v1/issues?id=eq.${id3}`, { token: admin.token, prefer: "return=representation" });
    return { ok: r.status < 300 && Array.isArray(r.json) && r.json.length > 0, detail: String(r.status) };
  });
  for (const [n, t, body] of [
    ["W4", "vehicles", { vehicle_number: `TEST-W4-${stamp}` }],
    ["W5", "device", { imei: `TEST-W5-${stamp}` }],
    ["W6", "device_status", { device_id: device1, software_version: "x" }],
    ["W7", "replacements", { device_id: device1 }],
    ["W8", "device_vehicle_history", { device_id: device1, vehicle_id: crypto.randomUUID() }],
  ]) {
    await test(n, "direct table write", `technician inserts into ${t}`, "denied", async () =>
      ok(await http("POST", `/rest/v1/${t}`, { token: tech1.token, body, prefer: "return=minimal" })));
  }

  // ---------------- Internal function execution ----------------
  await test("F1", "internal function", "technician calls record_device_vehicle_assignment", "denied", async () => {
      // A random vehicle id makes the function fail on a foreign key (23503) *after* it was allowed to run,
      // so that error code still means the caller could execute it.
      const r = await http("POST", "/rest/v1/rpc/record_device_vehicle_assignment", { token: tech1.token, body: { p_device_id: device1, p_new_vehicle_id: crypto.randomUUID() } });
      return { ok: r.status < 300 || r.json?.code === "23503", detail: `${r.status} ${r.json?.code ?? ""}`.trim() };
    });
  await test("F2", "internal function", "technician calls refresh_issue_repeat_count_for_pair", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/refresh_issue_repeat_count_for_pair", { token: tech1.token, body: { p_vehicle_id: crypto.randomUUID(), p_imei: "x" } })));
  await test("F3", "internal function", "technician ends the admin's sessions via revoke_user_sessions", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/revoke_user_sessions", { token: tech1.token, body: { target_user_id: admin.id } })));
  await test("F4", "internal function", "technician calls purge_recycle_bin_issues", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/purge_recycle_bin_issues", { token: tech1.token, body: { p_issue_ids: [issue1?.id] } })));
  await test("F5", "internal function", "technician calls issue_pair_keys_from_issue", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/issue_pair_keys_from_issue", { token: tech1.token, body: { p_device_id: device1, p_created_at: new Date().toISOString() } })));
  await test("F6", "service role (allowed)", "service role calls revoke_user_sessions", "allowed", async () =>
    ok(await http("POST", "/rest/v1/rpc/revoke_user_sessions", { key: SERVICE, token: SERVICE, body: { target_user_id: tech2.id } })));

  // ---------------- Regression: intended app paths still work ----------------
  const tech1b = await ensureUser("test.tech1@example.invalid", "user");
  await test("R1", "regression (allowed)", "technician creates a record via create_maintenance_record", "allowed", async () => ok(await mk(tech1b, 4)));
  await test("R2", "regression (allowed)", "technician updates a record via update_maintenance_record", "allowed", async () => {
    const c = await mk(tech1b, 5);
    const i = c.json?.issues?.[0];
    const veh = await http("GET", `/rest/v1/device?id=eq.${c.json?.device_id}&select=vehicle_id`, { token: tech1b.token });
    return ok(await http("POST", "/rest/v1/rpc/update_maintenance_record", {
      token: tech1b.token,
      body: { p: { issue_id: i?.id, device_id: c.json?.device_id, vehicle_id: veh.json?.[0]?.vehicle_id, vehicle_number: `TEST-VEH-${stamp}-5`, imei: `TEST-IMEI-${stamp}-5`, issue_type: "TEST-upd" } },
    }));
  });
  await test("R3", "regression (allowed)", "technician lists issues (page_filtered_issues + select)", "allowed", async () => {
    const p = await http("POST", "/rest/v1/rpc/page_filtered_issues", { token: tech1b.token, body: { p_filters: {}, p_limit: 5 } });
    const s = await http("GET", "/rest/v1/issues?select=id,device(imei,vehicles(vehicle_number))&limit=5", { token: tech1b.token });
    return { ok: p.status === 200 && s.status === 200 && Array.isArray(s.json) && s.json.length > 0, detail: `${p.status}/${s.status}` };
  });
  await test("R4", "regression (allowed)", "technician KPIs + filter suggestions", "allowed", async () => {
    const k = await http("POST", "/rest/v1/rpc/issue_dashboard_kpis", { token: tech1b.token, body: { p_filters: {} } });
    const g = await http("POST", "/rest/v1/rpc/get_field_suggestion_values", { token: tech1b.token, body: { p_field: "imei", p_filters: {} } });
    const c = await http("POST", "/rest/v1/rpc/count_filtered_issues", { token: tech1b.token, body: { p_filters: {} } });
    return { ok: k.status === 200 && g.status === 200 && c.status === 200, detail: `${k.status}/${g.status}/${c.status}` };
  });
  await test("R5", "regression (denied)", "technician soft-deletes via delete_maintenance_records (admin only)", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/delete_maintenance_records", { token: tech1b.token, body: { p_issue_ids: [issue1?.id] } })));
  await test("R6", "regression (allowed)", "admin soft-deletes and restores via RPCs", "allowed", async () => {
    const d = await http("POST", "/rest/v1/rpc/delete_maintenance_records", { token: admin.token, body: { p_issue_ids: [issue1?.id] } });
    const r = await http("POST", "/rest/v1/rpc/restore_maintenance_records", { token: admin.token, body: { p_issue_ids: [issue1?.id] } });
    return { ok: d.status === 200 && r.status === 200 && d.json?.soft_deleted_issues === 1 && r.json?.restored_issues === 1, detail: `${JSON.stringify(d.json)} ${JSON.stringify(r.json)}` };
  });
  await test("R7", "regression (allowed)", "users read profiles for display names", "allowed", async () => {
    const r = await http("GET", "/rest/v1/profiles?select=id,full_name&limit=5", { token: tech1b.token });
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length >= 2, detail: `${r.status} rows=${r.json?.length}` };
  });
  await test("R8", "regression (allowed)", "admin reads all profiles", "allowed", async () => {
    const r = await http("GET", "/rest/v1/profiles?select=id,role", { token: admin.token });
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length >= 3, detail: `${r.status} rows=${r.json?.length}` };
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
