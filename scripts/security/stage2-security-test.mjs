#!/usr/bin/env node
/**
 * Stage 2 security test suite (MNVR maintenance): ownership / recycle-bin
 * checks in update_maintenance_record (A-1) and the audit log (A-10).
 *
 * Real HTTP requests against local Supabase Auth + PostgREST.
 * SAFETY: refuses to run unless SUPABASE_URL points at localhost / 127.0.0.1.
 * Creates test users (test.*@example.invalid) and TEST-… records.
 *
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=… SERVICE_ROLE_KEY=… \
 *     node scripts/security/stage2-security-test.mjs [--json out.json]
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


const SVC = { key: SERVICE, token: SERVICE };
const isNotFound = (r) => r.status >= 400 && /NOT_FOUND/.test(String(r.json?.message ?? ""));
const isValidation = (r) => r.status >= 400 && /VALIDATION:/.test(String(r.json?.message ?? ""));

(async () => {
  const tech1 = await ensureUser("test.tech1@example.invalid", "user");
  const tech2 = await ensureUser("test.tech2@example.invalid", "user");
  const admin = await ensureUser("test.admin@example.invalid", "admin");
  const stamp = Date.now();

  const create = async (who, n) => {
    const r = await http("POST", "/rest/v1/rpc/create_maintenance_record", {
      token: who.token,
      body: { p: { vehicle_number: `TEST-S2-VEH-${stamp}-${n}`, imei: `TEST-S2-IMEI-${stamp}-${n}`, issue_type: "TEST", confirm_new_vehicle: true } },
    });
    if (r.status !== 200) throw new Error(`create failed: ${JSON.stringify(r.json)}`);
    const issue = r.json.issues[0];
    const veh = await http("GET", `/rest/v1/device?id=eq.${r.json.device_id}&select=vehicle_id`, SVC);
    return { issueId: issue.id, deviceId: r.json.device_id, vehicleId: veh.json[0].vehicle_id, n };
  };
  const upd = (who, rec, extra = {}) => http("POST", "/rest/v1/rpc/update_maintenance_record", {
    token: who.token,
    body: { p: { issue_id: rec.issueId, device_id: rec.deviceId, vehicle_id: rec.vehicleId,
                 vehicle_number: `TEST-S2-VEH-${stamp}-${rec.n}`, imei: `TEST-S2-IMEI-${stamp}-${rec.n}`,
                 issue_type: "TEST", ...extra } },
  });
  const auditFor = async (filter) => {
    // Read as an active admin: service_role holds no privilege on audit_log.
    const r = await http("GET", `/rest/v1/audit_log?${filter}&order=occurred_at.asc`, { token: admin.token });
    if (r.status !== 200) throw new Error(`audit read failed ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };

  const r1 = await create(tech1, 1);
  const r2 = await create(tech2, 2);

  // ---------------- A-1 ownership / recycle bin ----------------
  await test("O1", "ownership", "technician edits own record", "allowed", async () => ok(await upd(tech1, r1, { issue_type: "TEST-own-edit" })));
  await test("O2", "ownership", "technician edits another technician's record", "denied", async () => ok(await upd(tech2, r1, { issue_type: "TEST-foreign" })));
  await test("O3", "ownership", "admin edits a technician's record", "allowed", async () => ok(await upd(admin, r2, { issue_type: "TEST-admin-edit" })));
  await test("O4", "ownership", "technician changes status of another technician's record", "denied", async () => ok(await upd(tech2, r1, { status: "resolved" })));
  await test("O5", "binding", "technician passes another record's device_id with own issue_id", "denied", async () => {
    const r = await upd(tech1, { ...r1, deviceId: r2.deviceId });
    return { ok: r.status < 300, detail: `${r.status} ${isValidation(r) ? "VALIDATION" : r.json?.message ?? ""}` };
  });
  await test("O6", "binding", "technician passes an unrelated vehicle_id with own issue_id", "denied", async () => {
    const r = await upd(tech1, { ...r1, vehicleId: r2.vehicleId });
    return { ok: r.status < 300, detail: `${r.status} ${isValidation(r) ? "VALIDATION" : r.json?.message ?? ""}` };
  });
  await test("O7", "ownership", "update of a non-existent record", "denied", async () => {
    const r = await upd(admin, { ...r1, issueId: crypto.randomUUID() });
    return { ok: r.status < 300, detail: `${r.status} ${isNotFound(r) ? "NOT_FOUND" : r.json?.message ?? ""}` };
  });

  // recycle bin
  const del = await http("POST", "/rest/v1/rpc/delete_maintenance_records", { token: admin.token, body: { p_issue_ids: [r1.issueId] } });
  if (del.status !== 200) throw new Error(`soft delete failed ${JSON.stringify(del.json)}`);
  await test("O8", "recycle bin", "owner edits own record while it is in the recycle bin", "denied", async () => ok(await upd(tech1, r1, { issue_type: "TEST-binned" })));
  await test("O9", "recycle bin", "admin edits a record while it is in the recycle bin", "denied", async () => ok(await upd(admin, r1, { issue_type: "TEST-binned" })));
  const res = await http("POST", "/rest/v1/rpc/restore_maintenance_records", { token: admin.token, body: { p_issue_ids: [r1.issueId] } });
  await test("O10", "recycle bin", "owner edits own record again after restore", "allowed", async () => ok(await upd(tech1, r1, { issue_type: "TEST-after-restore" }), `restore=${res.status}`));

  // legacy record without creator
  const r3 = await create(tech1, 3);
  await http("PATCH", `/rest/v1/issues?id=eq.${r3.issueId}`, { ...SVC, body: { created_by: null }, prefer: "return=minimal" });
  await test("O11", "ownership", "technician edits a legacy record with no creator", "denied", async () => ok(await upd(tech1, r3, { issue_type: "TEST-legacy" })));
  await test("O12", "ownership", "admin edits a legacy record with no creator", "allowed", async () => ok(await upd(admin, r3, { issue_type: "TEST-legacy-admin" })));

  // ---------------- A-10 audit log ----------------
  await test("AU1", "audit content", "create is logged as INSERT on issues with actor and RPC path", "allowed", async () => {
    const rows = await auditFor(`table_name=eq.issues&record_id=eq.${r1.issueId}&action=eq.INSERT`);
    const a = rows[0];
    return { ok: rows.length === 1 && a.actor_id === tech1.id && a.actor_role === "authenticated" && a.request_path === "/rpc/create_maintenance_record" && a.visit_id === r1.issueId && a.new_values?.issue_type === "TEST",
             detail: `rows=${rows.length} path=${a?.request_path}` };
  });
  await test("AU2", "audit content", "edit is logged field by field (old -> new), only changed fields", "allowed", async () => {
    const rows = await auditFor(`table_name=eq.issues&record_id=eq.${r1.issueId}&action=eq.UPDATE&actor_id=eq.${tech1.id}`);
    const a = rows.find((x) => x.new_values?.issue_type === "TEST-own-edit");
    const keysMatch = a && JSON.stringify(Object.keys(a.old_values).sort()) === JSON.stringify([...a.changed_fields].sort()) && JSON.stringify(Object.keys(a.new_values).sort()) === JSON.stringify([...a.changed_fields].sort());
    return { ok: !!a && a.old_values.issue_type === "TEST" && keysMatch && !a.changed_fields.includes("created_at") && a.request_path === "/rpc/update_maintenance_record",
             detail: a ? `fields=${a.changed_fields.join("|")}` : "no row" };
  });
  await test("AU3", "audit content", "rejected edits leave no audit entries", "allowed", async () => {
    const rows = await auditFor(`record_id=eq.${r1.issueId}&actor_id=eq.${tech2.id}`);
    return { ok: rows.length === 0, detail: `rows by tech2=${rows.length}` };
  });
  await test("AU4", "audit content", "admin soft-delete and restore are logged with admin flag", "allowed", async () => {
    const rows = await auditFor(`table_name=eq.issues&record_id=eq.${r1.issueId}&actor_id=eq.${admin.id}`);
    const d = rows.find((x) => x.changed_fields?.includes("deleted_at") && x.new_values.deleted_at !== null);
    const r = rows.find((x) => x.changed_fields?.includes("deleted_at") && x.new_values.deleted_at === null);
    return { ok: !!d && !!r && d.actor_is_admin === true && d.request_path === "/rpc/delete_maintenance_records" && r.request_path === "/rpc/restore_maintenance_records", detail: `rows=${rows.length}` };
  });
  await test("AU5", "audit content", "service-role profile role change is logged", "allowed", async () => {
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { ...SVC, body: { role: "admin" }, prefer: "return=minimal" });
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech2.id}`, { ...SVC, body: { role: "user" }, prefer: "return=minimal" });
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${tech2.id}&actor_role=eq.service_role`);
    const up = rows.filter((x) => x.changed_fields?.includes("role"));
    return { ok: up.length >= 2 && up.at(-2).new_values.role === "admin" && up.at(-1).new_values.role === "user", detail: `role changes=${up.length}` };
  });
  await test("AU6", "audit content", "technician's own display-name change is logged", "allowed", async () => {
    const name = `test tech1 ${stamp}`;
    await http("PATCH", `/rest/v1/profiles?id=eq.${tech1.id}`, { token: tech1.token, body: { full_name: name }, prefer: "return=minimal" });
    const rows = await auditFor(`table_name=eq.profiles&record_id=eq.${tech1.id}&actor_id=eq.${tech1.id}`);
    return { ok: rows.some((x) => x.new_values?.full_name === name), detail: `rows=${rows.length}` };
  });
  await test("AU7", "audit persistence", "history survives permanent deletion; the deletion itself is logged", "allowed", async () => {
    await http("POST", "/rest/v1/rpc/delete_maintenance_records", { token: admin.token, body: { p_issue_ids: [r3.issueId] } });
    const pd = await http("POST", "/rest/v1/rpc/permanently_delete_maintenance_records", { token: admin.token, body: { p_issue_ids: [r3.issueId] } });
    const gone = await http("GET", `/rest/v1/issues?id=eq.${r3.issueId}&select=id`, SVC);
    const rows = await auditFor(`table_name=eq.issues&record_id=eq.${r3.issueId}`);
    const kinds = rows.map((x) => x.action);
    return { ok: pd.status === 200 && gone.json.length === 0 && kinds.includes("INSERT") && kinds.includes("UPDATE") && kinds.at(-1) === "DELETE" && rows.at(-1).old_values?.id === r3.issueId,
             detail: `pd=${pd.status} actions=${kinds.join(",")}` };
  });

  // ---------------- A-10 audit access / protection ----------------
  await test("AA1", "audit access", "anonymous reads audit_log", "denied", async () => {
    const r = await http("GET", "/rest/v1/audit_log?select=id&limit=1");
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length > 0, detail: `${r.status} rows=${Array.isArray(r.json) ? r.json.length : "-"}` };
  });
  await test("AA2", "audit access", "technician reads audit_log (even entries about own actions)", "denied", async () => {
    const r = await http("GET", "/rest/v1/audit_log?select=id&limit=5", { token: tech1.token });
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length > 0, detail: `${r.status} rows=${Array.isArray(r.json) ? r.json.length : "-"}` };
  });
  await test("AA3", "audit access", "admin reads audit_log", "allowed", async () => {
    const r = await http("GET", "/rest/v1/audit_log?select=id,action,table_name&limit=5", { token: admin.token });
    return { ok: r.status === 200 && Array.isArray(r.json) && r.json.length > 0, detail: `${r.status} rows=${r.json?.length}` };
  });
  await test("AA4", "audit protection", "technician inserts a fake audit entry", "denied", async () =>
    ok(await http("POST", "/rest/v1/audit_log", { token: tech1.token, body: { action: "UPDATE", table_name: "issues" }, prefer: "return=minimal" })));
  await test("AA5", "audit protection", "admin inserts a fake audit entry", "denied", async () =>
    ok(await http("POST", "/rest/v1/audit_log", { token: admin.token, body: { action: "UPDATE", table_name: "issues" }, prefer: "return=minimal" })));
  const someId = (await auditFor("select=id&limit=1"))[0]?.id;
  await test("AA6", "audit protection", "admin edits an audit entry", "denied", async () => {
    const r = await http("PATCH", `/rest/v1/audit_log?id=eq.${someId}`, { token: admin.token, body: { table_name: "x" }, prefer: "return=representation" });
    return { ok: r.status < 300 && Array.isArray(r.json) && r.json.length > 0, detail: String(r.status) };
  });
  await test("AA7", "audit protection", "admin deletes an audit entry", "denied", async () => {
    const r = await http("DELETE", `/rest/v1/audit_log?id=eq.${someId}`, { token: admin.token, prefer: "return=representation" });
    return { ok: r.status < 300 && Array.isArray(r.json) && r.json.length > 0, detail: String(r.status) };
  });
  await test("AA8", "audit protection", "service role edits or deletes an audit entry", "denied", async () => {
    const u = await http("PATCH", `/rest/v1/audit_log?id=eq.${someId}`, { ...SVC, body: { table_name: "x" }, prefer: "return=representation" });
    const d = await http("DELETE", `/rest/v1/audit_log?id=eq.${someId}`, { ...SVC, prefer: "return=representation" });
    const still = await http("GET", `/rest/v1/audit_log?id=eq.${someId}&select=table_name`, { token: admin.token });
    const changed = (u.status < 300 && u.json?.length) || (d.status < 300 && d.json?.length) || still.json?.[0]?.table_name === "x" || still.json?.length === 0;
    return { ok: !!changed, detail: `patch=${u.status} delete=${d.status}` };
  });
  await test("AA9", "audit protection", "technician calls the audit trigger function directly", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/tg_audit_row", { token: tech1.token, body: {} })));
  await test("AA10", "audit access", "service role reads audit_log (no grant; admin-only read)", "denied", async () => {
    const r = await http("GET", "/rest/v1/audit_log?select=id&limit=1", SVC);
    return { ok: r.status === 200 && Array.isArray(r.json), detail: `${r.status}${r.json?.code ? " " + r.json.code : ""}` };
  });
  await test("AA11", "audit protection", "service role inserts a fake audit entry", "denied", async () =>
    ok(await http("POST", "/rest/v1/audit_log", { ...SVC, body: { action: "UPDATE", table_name: "issues" }, prefer: "return=minimal" })));
  await test("AA12", "audit protection", "service role calls the audit trigger function directly", "denied", async () =>
    ok(await http("POST", "/rest/v1/rpc/tg_audit_row", { ...SVC, body: {} })));

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx > 0) {
    const fs = await import("node:fs");
    fs.writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  }
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
