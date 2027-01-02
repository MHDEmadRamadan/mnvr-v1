// Phase 1 rules, called through the API as real signed-in users. LOCAL ONLY (lib.mjs refuses other hosts).
// Expects a database with the Step 1 sample data that was loaded BEFORE the Phase 1 migrations ran.
import { execFileSync } from "node:child_process";
import { http, login, rpc, sql, SERVICE, DB } from "../step1/lib.mjs";
const out = [];
const t = async (id, what, fn) => { let ok = false, d = ""; try { const r = await fn(); [ok, d] = Array.isArray(r) ? r : [r, ""]; } catch (e) { d = String(e.message).replace(/\s+/g, " ").slice(0, 300); } out.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(4)} ${what}${d !== "" ? "  [" + d + "]" : ""}`); };
const U = { t1: await login("tech1"), t2: await login("tech2"), ad: await login("admin") };
const S = Date.now().toString().slice(-7), V = (n) => `TEST-P1-V-${S}-${n}`, I = (n) => `TEST-P1-I-${S}-${n}`;
const NEW = { records_missing_readings: true };
const add = (u, v, i, x = {}) => rpc(u, "create_maintenance_record", { p: { ...NEW, vehicle_number: v, imei: i, issue_type: "TEST", ...x } });
const last = (r) => { if (r.status !== 200) throw new Error(JSON.stringify(r.json)); return r.json.issues[0].id; };
const mk = async (u, v, i, x = {}) => last(await add(u, v, i, { confirm_new_vehicle: true, ...x }));
const vid = (n) => sql(`select id from vehicles where vehicle_number='${n}'`);
const devVeh = (i) => sql(`select v.vehicle_number from device d join vehicles v on v.id=d.vehicle_id where imei='${i}'`);
const recVeh = (id) => sql(`select v.vehicle_number from issues i join vehicles v on v.id=i.vehicle_id where i.id='${id}'`);
const own = (tb, id) => sql(`select to_jsonb(x)-'id'-'created_at' from ${tb} x where issue_id='${id}'`);
const all = (id) => ["device_status", "hardware", "storage", "replacements"].map((x) => own(x, id)).join("|");
const row = (id) => sql(`select to_jsonb(i)-'repeat_count' from issues i where id='${id}'`);
// what the new form sends for a record: every stored value and only its own row ids
const form = (id) => JSON.parse(sql(`select jsonb_strip_nulls(jsonb_build_object('issue_id',i.id,'device_id',i.device_id,'vehicle_id',i.vehicle_id,'vehicle_number',v.vehicle_number,'imei',d.imei,'device_tickets',d.tickets,'issue_type',i.issue_type,'issue_description',i.description,
 'device_status_id',a.id,'software_version',a.software_version,'flespi_status',a.flespi_status,'ssh_status',a.ssh_status,'hardware_id',h.id,'motherboard_type',h.motherboard_type,'storage_id',s.id,'ssd_type',s.ssd_type,'disk_health',s.disk_health,'power_on_hours',s.power_on_hours,'power_cycles',s.power_cycles,'power_off',s.power_off,'lifetime',s.lifetime,'replacements_id',r.id,'ssd',r.ssd,'motherboard',r.motherboard,'sata_cable',r.sata_cable))
 from issues i join device d on d.id=i.device_id left join vehicles v on v.id=i.vehicle_id left join device_status a on a.issue_id=i.id left join hardware h on h.issue_id=i.id left join storage s on s.issue_id=i.id left join replacements r on r.issue_id=i.id where i.id='${id}'`));
const edit = (u, id, x = {}) => rpc(u, "update_maintenance_record", { p: { ...NEW, ...form(id), ...x } });
const asks = (r, ...k) => { const g = r.status >= 400 && /^CONFIRM:/.test(r.json.message) ? JSON.parse(r.json.details).map((x) => x.kind).sort().join() : `no question (${r.status} ${r.json?.message ?? ""})`; return [g === k.sort().join(), g]; };
const refused = (r, re) => [r.status >= 400 && re.test(r.json.message), `${r.status} ${r.json?.message ?? ""}`];
const seeded = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const psqlFails = (q, re) => { try { execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-At", "-c", q], { encoding: "utf8", stdio: "pipe" }); return [false, "accepted"]; } catch (e) { const m = String(e.stderr).split("\n").find((x) => /ERROR/.test(x)) ?? ""; return [re.test(m), m.slice(0, 170)]; } };
const PROT = /PROTECTED/;
const full = { software_version: "1.0", flespi_status: "Online", ssh_status: true, motherboard_type: "V2", ssd_type: "Kingston", disk_health: false, power_on_hours: 41000, power_cycles: 5, power_off: 0, lifetime: 9, ssd: "NEW" };

// --- links for earlier records
await t("L1", "Every device with one record: readings linked to it", () => sql("select count(*) from storage s where issue_id is null and (select count(*) from issues i where i.device_id=s.device_id)=1") === "0");
await t("L2", "Devices with several earlier records: nothing linked", () => { const n = sql("select count(*) from issues i join device d on d.id=i.device_id where d.imei like 'TEST-IMEI-REPEAT%' and exists(select 1 from storage s where s.issue_id=i.id)"); return [n === "0", n + " linked"]; });
await t("L3", "Earlier visits keep the vehicle of their date", () => { const x = [recVeh(seeded(27)), recVeh(seeded(28))].join(" / "); return [x === "TEST-VEH-0041 / TEST-VEH-0042", x]; });
await t("L4", "No earlier record was marked as edited", () => sql("select count(*) from issues where edited_at is not null and id::text like '00000000-0000-4000%'") === "0");

// --- independent readings
const a1 = await mk(U.t1, V("A"), I("A"), { ...full, device_tickets: "6001" }), before = all(a1), rowBefore = row(a1);
const a2 = last(await add(U.t2, V("A"), I("A"), { ssd_type: "Samsung", disk_health: true, power_on_hours: 12 }));
await t("R1", "A second visit leaves the first visit's readings alone", () => all(a1) === before);
await t("R2", "A second visit does not mark the first as edited", () => row(a1) === rowBefore);
await t("R3", "Both visits show repeat count 2", () => sql(`select string_agg(repeat_count::text,',') from issues where id in ('${a1}','${a2}')`) === "2,2");
await t("R4", "Editing the second visit changes only its own readings", async () => { const r = await edit(U.t2, a2, { power_on_hours: 99 }); return [r.status === 200 && all(a1) === before && /"power_on_hours": 99/.test(own("storage", a2)), r.status]; });
await t("R5", "Editing the older visit changes only its own readings", async () => { const b = all(a2); const r = await edit(U.t1, a1, { lifetime: 8 }); return [r.status === 200 && all(a2) === b && /"lifetime": 8/.test(own("storage", a1)), r.status]; });
await t("R6", "One row of each kind per visit, all four kinds", () => { const n = sql(`select (select count(*) from device_status where issue_id='${a1}')||','||(select count(*) from hardware where issue_id='${a1}')||','||(select count(*) from storage where issue_id='${a1}')||','||(select count(*) from replacements where issue_id='${a1}')`); return [n === "1,1,1,1", n]; });
await t("R7", "Another visit's reading ids are refused", async () => refused(await edit(U.t1, a1, { storage_id: form(a2).storage_id }), /do not belong/));

// --- not recorded
const n1 = await mk(U.t1, V("N"), I("N"));
await t("N1", "Empty readings are saved as empty, not No or 0", () => { const x = sql(`select a.ssh_status is null and s.disk_health is null and s.power_on_hours is null and s.power_cycles is null and s.power_off is null and s.lifetime is null from storage s join device_status a using (issue_id) where issue_id='${n1}'`); return x === "t"; });
await t("N2", "A typed 0 and a chosen No stay 0 and No", async () => { const id = await mk(U.t1, V("N"), I("N2"), { ssh_status: false, disk_health: false, power_off: 0 }); return sql(`select a.ssh_status=false and s.disk_health=false and s.power_off=0 and s.lifetime is null from storage s join device_status a using (issue_id) where issue_id='${id}'`) === "t"; });
await t("N3", "A reading can be cleared again", async () => { await edit(U.t1, n1, { disk_health: true, lifetime: 5 }); const p = form(n1); await rpc(U.t1, "update_maintenance_record", { p: { ...NEW, ...p, disk_health: null, lifetime: null } }); return sql(`select disk_health is null and lifetime is null from storage where issue_id='${n1}'`) === "t"; });

// --- visit unknown
const rep = seeded(24), shared = () => sql("select string_agg(to_jsonb(s)::text,'|' order by id) from storage s where issue_id is null");
const sharedBefore = shared();
await t("K1", "Saving a Visit unknown record without readings keeps it unknown", async () => { const r = await edit(U.t1, rep, { issue_description: "TEST note" }); return [r.status === 200 && all(rep) === "|||" && shared() === sharedBefore, r.status + " " + (r.json?.message ?? "")]; });
await t("K2", "Entering one reading saves that section only; the shared values stay", async () => { const r = await edit(U.t1, rep, { power_on_hours: 41000 }); return [r.status === 200 && /41000/.test(own("storage", rep)) && own("device_status", rep) === "" && own("replacements", rep) === "" && shared() === sharedBefore, r.status]; });

// --- vehicles: add
await t("A1", "Unknown vehicle asks before it is created", async () => asks(await add(U.t1, V("Q"), I("Q")), "new_vehicle"));
await t("A2", "...and nothing was saved", () => sql(`select count(*) from vehicles where vehicle_number='${V("Q")}'`) + sql(`select count(*) from device where imei='${I("Q")}'`) === "00");
await mk(U.t2, V("B"), I("B"));
await t("A3", "Known device on another vehicle asks before it moves", async () => asks(await add(U.t1, V("B"), I("A")), "move_device"));
await t("A4", "Known device and unknown vehicle asks both", async () => asks(await add(U.t1, V("Z"), I("A")), "move_device", "new_vehicle"));
await t("A5", "An answer given for another starting vehicle is refused", async () => asks(await add(U.t1, V("B"), I("A"), { confirm_move_from: vid(V("B")) }), "move_device"));
let a3; await t("A6", "Confirmed: the device moves, earlier records keep their vehicle", async () => { a3 = last(await add(U.t1, V("B"), I("A"), { confirm_move_from: vid(V("A")) })); const x = [devVeh(I("A")), recVeh(a1), recVeh(a2), recVeh(a3)].map((y) => y.slice(-1)).join(""); return [x === "BAAB", x]; });
await t("A7", "Assignment history has one open and one closed entry", () => sql(`select count(*) filter (where unassigned_at is null)||','||count(*) filter (where unassigned_at is not null) from device_vehicle_history h join device d on d.id=h.device_id where imei='${I("A")}'`) === "1,1");
await t("A8", "Repeat counts follow device and vehicle", () => { const x = sql(`select string_agg(repeat_count::text,',' order by created_at) from issues where id in ('${a1}','${a2}','${a3}')`); return [x === "2,2,1", x]; });
await t("A9", "Same number in small letters finds the existing vehicle", async () => { const id = last(await add(U.t1, V("B").toLowerCase(), I("B9"))); return recVeh(id) === V("B"); });

// --- vehicles: edit
await t("E1", "Older visit: a vehicle change asks for this record only", async () => asks(await edit(U.t1, a1, { vehicle_number: V("B") }), "record_only"));
await t("E2", "Confirmed: only that record changes", async () => { const b = [recVeh(a2), recVeh(a3), devVeh(I("A"))].join(); const r = await edit(U.t1, a1, { vehicle_number: V("B"), confirm_record_only: true }); return [r.status === 200 && recVeh(a1) === V("B") && [recVeh(a2), recVeh(a3), devVeh(I("A"))].join() === b, r.status]; });
await t("E3", "Repeat counts are recalculated for both groups, without marking others as edited", () => { const x = sql(`select string_agg(repeat_count::text,',' order by created_at) from issues where id in ('${a1}','${a2}','${a3}')`); return [x === "2,1,2" && sql(`select edited_at is null from issues where id='${a3}'`) === "t", x]; });
await t("E4", "Newest visit: a vehicle change asks to move the device", async () => asks(await edit(U.t1, a3, { vehicle_number: V("A") }), "move_device"));
await t("E5", "Unknown vehicle on an edit asks and never renames the shared vehicle", async () => { const q = asks(await edit(U.t1, a3, { vehicle_number: V("NEW") }), "move_device", "new_vehicle"); const id = vid(V("B")); const r = await edit(U.t1, a3, { vehicle_number: V("NEW"), confirm_new_vehicle: true, confirm_move_from: id }); return [q[0] && r.status === 200 && sql(`select vehicle_number from vehicles where id='${id}'`) === V("B") && devVeh(I("A")) === V("NEW") && recVeh(a1) === V("B"), q[1] + " " + r.status]; });
await t("E6", "IMEI of a colleague's device: asks, then neither device moves and their readings stay", async () => { const b1 = sql(`select i.id from issues i join device d on d.id=i.device_id where imei='${I("B")}'`), b = all(b1) + row(b1); const id = await mk(U.t1, V("A"), I("E6"), { ssd_type: "Mine" }); const q = asks(await edit(U.t1, id, { imei: I("B") }), "record_only"); const r = await edit(U.t1, id, { imei: I("B"), confirm_record_only: true }); return [q[0] && r.status === 200 && devVeh(I("B")) === V("B") && all(b1) + row(b1) === b && /Mine/.test(own("storage", id)) && sql(`select d.imei from storage s join device d on d.id=s.device_id where issue_id='${id}'`) === I("B"), q[1] + " " + r.status + " " + (r.json?.message ?? "")]; });
await t("E7", "IMEI of a known device on the same vehicle: no question", async () => { const id = await mk(U.t1, V("B"), I("E7")); const r = await edit(U.t1, id, { imei: I("B") }); return [r.status === 200 && devVeh(I("B")) === V("B"), r.status]; });
await t("E8", "A new IMEI creates a new device; the old device is not renamed", async () => { const id = await mk(U.t1, V("A"), I("E8")); const r = await edit(U.t1, id, { imei: I("E8b") }); return [r.status === 200 && devVeh(I("E8b")) === V("A") && devVeh(I("E8")) === V("A"), r.status]; });

// --- permissions
await t("P1", "A technician cannot edit a colleague's record", async () => refused(await edit(U.t1, a2), /only edit maintenance records you created/));
await t("P2", "A technician gets the clear message for a record without a creator", async () => refused(await edit(U.t1, seeded(5)), /Only an Admin can edit this record, because its creator was not recorded/));
await t("P3", "An Admin can edit it, and no owner is assigned", async () => { const r = await edit(U.ad, seeded(5), { issue_description: "TEST admin edit" }); return [r.status === 200 && sql(`select created_by is null from issues where id='${seeded(5)}'`) === "t", r.status]; });
await t("P4", "A record in the Recycle Bin cannot be edited, even by an Admin", async () => refused(await edit(U.ad, seeded(30)), /recycle bin/));
await t("P5", "Direct table writes are blocked for technicians and Admins", async () => { const r = []; for (const u of [U.t1, U.ad]) for (const x of ["storage", "device_status", "hardware", "replacements", "issues", "device", "vehicles"]) r.push((await http("PATCH", `/rest/v1/${x}?id=neq.${seeded(0)}`, { token: u.token, body: { created_at: "2020-01-01" } })).status); return [r.every((s) => s >= 400), r.join()]; });
await t("P6", "Internal helper functions cannot be called", async () => { const r = []; for (const [f, b] of [["phase1_save_readings", { p: {}, p_issue_id: a1, p_device_id: a1, p_partial: false, p_old_app: false }], ["phase1_create_vehicle", { p_number: "X" }], ["phase1_refresh_repeat_count", { p_device_id: a1, p_vehicle_id: a1, p_created_at: "2026-01-01" }]]) r.push((await rpc(U.t1, f, b)).status); return [r.every((s) => s >= 400), r.join()]; });
await t("P7", "A visitor who is not signed in cannot save", async () => { const r = await http("POST", "/rest/v1/rpc/create_maintenance_record", { body: { p: { vehicle_number: "X", imei: "X" } } }); return [r.status >= 400, r.status]; });

// --- lists, filters, Recycle Bin
const ids = async (f) => { const r = await rpc(U.ad, "page_filtered_issues", { p_filters: f, p_limit: 1000 }); if (r.status !== 200) throw new Error(JSON.stringify(r.json)); return r.json.map((x) => x.id); };
await t("F1", "Vehicle filter finds a record by its vehicle at the visit", async () => { const x = await ids({ vehicleNumber: V("A") }); return x.includes(a2) && !x.includes(a3); });
await t("F2", "Reading filters use the visit's own readings", async () => { const x = await ids({ ssdType: "Samsung", deviceImei: I("A") }); return [x.join() === a2, x.length]; });
await t("F3", "Disk health: Yes, No and Not recorded", async () => { const [y, n, z] = [await ids({ diskHealth: true }), await ids({ diskHealth: false }), await ids({ diskHealth: "notRecorded" })]; return [y.includes(a2) && n.includes(a1) && z.includes(n1) && ![...y, ...n].includes(n1), `${y.length}/${n.length}/${z.length}`]; });
await t("F4", "Visit unknown records match no reading filter", async () => { const u = [seeded(25), seeded(26), seeded(27), seeded(28)]; const x = [...await ids({ diskHealth: true }), ...await ids({ diskHealth: false }), ...await ids({ diskHealth: "notRecorded" }), ...await ids({ simChanged: "false" }), ...await ids({ powerOnHoursMin: 0 })]; return !u.some((i) => x.includes(i)); });
await t("F5", "Suggestions and KPI cards answer", async () => { const a = await rpc(U.ad, "get_field_suggestion_values", { p_field: "vehicle_number" }), b = await rpc(U.ad, "issue_dashboard_kpis", { p_filters: {} }); return [a.status === 200 && a.json.includes(V("A")) && b.status === 200, `${a.json.length} vehicles`]; });
await t("F6", "Sorting by vehicle, flespi and repeat count answers", async () => { for (const k of ["vehicle_number", "flespi_status", "repeat_count", "imei"]) for (const s of [true, false]) if ((await rpc(U.ad, "page_filtered_issues", { p_filters: {}, p_sort_key: k, p_sort_asc: s })).status !== 200) return [false, k]; return true; });
await t("B1", "Recycle Bin and restore keep readings and update the count", async () => { const b = all(a2); await rpc(U.ad, "delete_maintenance_records", { p_issue_ids: [a2] }); await rpc(U.ad, "restore_maintenance_records", { p_issue_ids: [a2] }); return all(a2) === b && recVeh(a2) === V("A"); });
await t("B2", "Permanent delete removes only that record's readings and keeps a vehicle in use", async () => { const b = all(a1); const x = await mk(U.t1, V("B"), I("A"), { confirm_move_from: vid(V("NEW")) }); await rpc(U.ad, "delete_maintenance_records", { p_issue_ids: [x] }); const r = await rpc(U.ad, "permanently_delete_maintenance_records", { p_issue_ids: [x] }); return [r.status === 200 && all(x) === "|||" && all(a1) === b && vid(V("B")) !== "", JSON.stringify(r.json)]; });
await t("B3", "Permanent delete keeps a vehicle that an older record still names", async () => { const d1 = await mk(U.t1, V("OLD"), I("M1")); await mk(U.t1, V("M"), I("M1"), { confirm_move_from: vid(V("OLD")) }); const only = await mk(U.t1, V("OLD"), I("M2")); await rpc(U.ad, "delete_maintenance_records", { p_issue_ids: [only] }); const r = await rpc(U.ad, "permanently_delete_maintenance_records", { p_issue_ids: [only] }); return [r.status === 200 && recVeh(d1) === V("OLD"), JSON.stringify(r.json)]; });

// --- the previous app version with the new database (application-only rollback)
const oldForm = (id) => { const f = form(id); const n = JSON.parse(sql(`select jsonb_build_object('device_status_id',(select id from device_status where device_id=i.device_id order by created_at desc limit 1),'hardware_id',(select id from hardware where device_id=i.device_id order by created_at desc limit 1),'storage_id',(select id from storage where device_id=i.device_id order by created_at desc limit 1),'replacements_id',(select id from replacements where device_id=i.device_id order by created_at desc limit 1),'vehicle_id',d.vehicle_id,'vehicle_number',v.vehicle_number) from issues i join device d on d.id=i.device_id join vehicles v on v.id=d.vehicle_id where i.id='${id}'`)); const z = { ssh_status: false, disk_health: false, power_on_hours: 0, power_cycles: 0, power_off: 0, lifetime: 0 }; return { ...z, ...f, ...n }; };
const o1 = await mk(U.t1, V("O"), I("O"), full), o1b = all(o1);
let o2; await t("O1", "Old app adds a visit: earlier readings stay", async () => { const r = await rpc(U.t1, "create_maintenance_record", { p: { vehicle_number: V("O"), imei: I("O"), issue_type: "TEST", ssd_type: "Second", ssh_status: false, disk_health: true, power_on_hours: 3 } }); o2 = last(r); return all(o1) === o1b && /Second/.test(own("storage", o2)); });
await t("O2", "Old app edits the newest visit: only that visit changes", async () => { const r = await rpc(U.t1, "update_maintenance_record", { p: { ...oldForm(o2), ssd_type: "Second-b" } }); return [r.status === 200 && all(o1) === o1b && /Second-b/.test(own("storage", o2)), `${r.status} ${r.json?.message ?? ""}`]; });
await t("O3", "Old app edits an older visit: refused, nothing changes", async () => { const b = all(o1) + all(o2); const r = await rpc(U.t1, "update_maintenance_record", { p: oldForm(o1) }); return [r.status >= 400 && all(o1) + all(o2) === b, r.json?.message]; });
await t("O4", "Old app does not turn an empty reading into No or 0", async () => { const id = await mk(U.t1, V("O"), I("O4")); const r = await rpc(U.t1, "update_maintenance_record", { p: { ...oldForm(id), issue_description: "TEST" } }); return [r.status === 200 && sql(`select a.ssh_status is null and s.disk_health is null and s.power_on_hours is null and s.lifetime is null from storage s join device_status a using(issue_id) where issue_id='${id}'`) === "t", `${r.status} ${r.json?.message ?? ""}`]; });
await t("O5", "Old app: unknown vehicle and device move are refused", async () => { const q = asks(await rpc(U.t1, "create_maintenance_record", { p: { vehicle_number: V("NOPE"), imei: I("O"), issue_type: "T" } }), "move_device", "new_vehicle"); return q; });
await t("O6", "Old app edits a Visit unknown record: refused, shared values stay", async () => { const b = shared(); const r = await rpc(U.t1, "update_maintenance_record", { p: oldForm(seeded(27)) }); return [r.status >= 400 && shared() === b, r.json?.message]; });

// --- guards, as the database owner
await t("G1", "A direct change to a saved reading is refused", () => psqlFails(`update storage set lifetime=1 where issue_id='${a1}'`, PROT));
await t("G2", "A shared reading cannot be changed or assigned", () => psqlFails(`update storage set issue_id='${seeded(25)}' where issue_id is null`, PROT));
await t("G3", "A reading without a record cannot be added", () => psqlFails(`insert into storage (device_id) select id from device limit 1`, PROT));
await t("G4", "A record's vehicle cannot be changed outside a save", () => psqlFails(`update issues set vehicle_id=(select id from vehicles where vehicle_number='${V("O")}') where id='${a1}'`, PROT));
await t("G5", "The service key cannot change a saved reading either", async () => { const r = await http("PATCH", `/rest/v1/storage?issue_id=eq.${a1}`, { key: SERVICE, token: SERVICE, body: { lifetime: 1 } }); return refused(r, PROT); });
for (const [id, f] of [["G6", "supabase/migrations/20261220100100_stage2_update_rpc_ownership.sql"], ["G7", "supabase/migrations/20260813200137_jordan_report_url.sql"], ["G8", "supabase/schema/issues.sql"], ["G9", "supabase/migrations/20260704090000_drop_issues_vehicle_id.sql"]])
  await t(id, `Running ${f.split("/").pop()} again cannot restore old behavior`, () => { try { execFileSync("psql", [DB, "-1", "-v", "ON_ERROR_STOP=1", "-f", f], { encoding: "utf8", stdio: "pipe" }); } catch (e) { const m = String(e.stderr).split("\n").find((x) => /ERROR/.test(x)) ?? ""; return [PROT.test(m) || /ERROR/.test(m), m.slice(-150)]; } return [false, "accepted"]; });
await t("G10", "After those attempts the save functions and links are intact", () => sql("select count(*) from pg_proc where proname in ('create_maintenance_record','update_maintenance_record') and prosrc like '%phase1:independent-readings%'") === "2" && sql("select count(*) from information_schema.columns where table_schema='public' and ((table_name='issues' and column_name='vehicle_id') or column_name='issue_id') and table_name in ('issues','storage','hardware','device_status','replacements')") === "5");
// "cascade", because an access rule now depends on the column and PostgreSQL would refuse a plain drop before the guard runs.
await t("G11", "Removing a link column is refused, even with cascade", () => psqlFails("alter table storage drop column issue_id cascade", PROT));

// --- two people at once
await t("C1", "Ten visits saved at the same moment: ten records, each with its own readings", async () => { const r = await Promise.all([...Array(10)].map((_, k) => add(k % 2 ? U.t1 : U.t2, V("A"), I("C"), { power_on_hours: 100 + k }))); const x = sql(`select count(*)||','||count(distinct s.power_on_hours)||','||min(repeat_count)||','||max(repeat_count) from issues i join device d on d.id=i.device_id join storage s on s.issue_id=i.id where d.imei='${I("C")}'`); return [r.every((y) => y.status === 200) && x === "10,10,10,10", `${x} ${r.filter((y) => y.status !== 200).map((y) => y.json.message)}`]; });
await t("C2", "New visits and edits for one device at the same moment: all are saved", async () => { const ids = sql(`select string_agg(i.id::text,',') from issues i join device d on d.id=i.device_id where d.imei='${I("C")}' and i.created_by=(select id from profiles where email like '%tech1%')`).split(","); const r = []; for (let k = 0; k < 8; k++) r.push(...await Promise.all([...ids.slice(0, 4).map((id) => edit(U.t1, id, { lifetime: k })), ...[0, 1, 2, 3].map(() => add(U.t2, V("A"), I("C"), { lifetime: k }))])); const bad = r.filter((y) => y.status !== 200); return [!bad.length, `${r.length - bad.length} of ${r.length} ${bad[0]?.json?.message ?? ""}`]; });
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`); process.exit(out.every(Boolean) ? 0 : 1);
