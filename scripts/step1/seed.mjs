// Loads invented Issue Tab data through the app's own create function, as the test users. LOCAL ONLY.
import { http, login, rpc, sql, sqlNoTriggers, SERVICE, PW, EMAILS } from "./lib.mjs";
if (Number(sql("select count(*) from issues")) > 0) { console.error("Database is not empty; reset the local database first"); process.exit(2); }
const names = { tech1: "TEST Technician One", tech2: "TEST Technician Two", admin: "TEST Admin" };
for (const k of Object.keys(EMAILS)) {
  const r = await http("POST", "/auth/v1/admin/users", { key: SERVICE, token: SERVICE, body: { email: EMAILS[k], password: PW, email_confirm: true, user_metadata: { full_name: names[k] } } });
  if (r.status >= 300) throw new Error(JSON.stringify(r.json));
  sql(`update profiles set role='${k === "admin" ? "admin" : "user"}', full_name='${names[k]}' where id='${r.json.id}'`);
}
const U = { tech1: await login("tech1"), tech2: await login("tech2"), admin: await login("admin") };
const pick = (a, i) => a[i % a.length], pad = (n) => String(n).padStart(4, "0");
const base = (n) => ({ // a fully measured visit
  vehicle_number: `TEST-VEH-${pad(1 + (n % 9))}`, imei: `TEST-IMEI-${pad(n)}`, issue_type: pick(["SSD", "Motherboard", "PMM", "Screen"], n),
  device_tickets: n % 4 === 0 ? String(5000 + n) : "", software_version: pick(["4.1.0", "4.2.3", "4.3.1"], n), flespi_status: pick(["Online", "Offline"], n), screen_status: pick(["OK", "Flicker", "Dead"], n), dotmatrix_status: pick(["OK", "Missing rows"], n),
  ssh_status: n % 2 === 0, pmm_software: pick(["2.05", "2.10"], n), motherboard_type: pick(["V2", "V3"], n), pmm_type: pick(["PMM-A", "PMM-B"], n), ssd_type: pick(["Kingston", "Samsung", "Transcend"], n),
  disk_health: n % 3 !== 0, power_on_hours: 1000 + n * 137, power_cycles: 50 + n * 7, power_off: 5 + n, lifetime: 100 - n, ssd: pick(["No", "NEW", "USED"], n), motherboard: pick(["No", "No", "NEW"], n), sata_cable: pick(["No", "USED"], n),
  motherboard_issue: n % 4 === 1 ? "No boot" : "", pmm_issue: n % 4 === 2 ? "No charge" : "", ssd_issue: n % 4 === 0 ? "Bad sectors" : "", other_issue: "", device_changed: n % 7 === 0, pmm_replaced: n % 5 === 0, jordan_reported: false });
const V = [];
const add = (who, date, p, note) => V.push({ who, date, note, p });
for (let n = 1; n <= 20; n++) add(n % 2 ? "tech1" : "tech2", `2026-10-${String(n).padStart(2, "0")}T08:00:00Z`, base(n), "single visit");
for (const n of [3, 8, 13]) Object.assign(V[n - 1].p, { jordan_reported: true, jordan_reviewed_by: "TEST Reviewer", jordan_report_note: `TEST note ${n}`, jordan_report_url: `https://example.invalid/report/${n}` });
// untouched optional fields: what the form sends when nobody enters a reading
for (const n of [21, 22, 23]) add("tech1", `2026-11-0${n - 20}T08:00:00Z`, { vehicle_number: "TEST-VEH-0009", imei: `TEST-IMEI-${pad(n)}`, issue_type: "Software", ssh_status: false, disk_health: false, power_on_hours: 0, power_cycles: 0, power_off: 0, lifetime: 0, ssd: "No", motherboard: "No", sata_cable: "No" }, "readings left empty");
// one device, three visits, two technicians
add("tech1", "2026-09-05T08:00:00Z", { ...base(31), vehicle_number: "TEST-VEH-0031", imei: "TEST-IMEI-REPEAT-A", issue_type: "SSD", ssd_type: "Kingston", disk_health: false, power_on_hours: 41000, device_tickets: "6001" }, "repeat A, visit 1");
add("tech2", "2026-10-25T08:00:00Z", { ...base(32), vehicle_number: "TEST-VEH-0031", imei: "TEST-IMEI-REPEAT-A", issue_type: "SSD", ssd_type: "Samsung", disk_health: true, power_on_hours: 12, device_tickets: "6002" }, "repeat A, visit 2");
add("tech1", "2026-12-10T08:00:00Z", { ...base(33), vehicle_number: "TEST-VEH-0031", imei: "TEST-IMEI-REPEAT-A", issue_type: "Screen", ssd_type: "Samsung", disk_health: true, power_on_hours: 900, device_tickets: "" }, "repeat A, visit 3, ticket left empty");
// one device, two visits, moved to another vehicle
add("tech1", "2026-09-10T08:00:00Z", { ...base(41), vehicle_number: "TEST-VEH-0041", imei: "TEST-IMEI-REPEAT-B" }, "repeat B, visit 1");
add("tech2", "2026-12-12T08:00:00Z", { ...base(42), vehicle_number: "TEST-VEH-0042", imei: "TEST-IMEI-REPEAT-B" }, "repeat B, visit 2 on another vehicle");
add("tech2", "2026-12-01T08:00:00Z", base(51), "in the Recycle Bin"); add("tech1", "2026-12-02T08:00:00Z", base(52), "in the Recycle Bin");
const made = [];
for (const [i, v] of V.entries()) {
  const label = `TEST visit ${pad(i + 1)} (${v.note})`;
  const r = await rpc(U[v.who], "create_maintenance_record", { p: { ...v.p, issue_description: label } });
  if (r.status !== 200) throw new Error(label + " " + JSON.stringify(r.json));
  made.push([r.json.issues.find((x) => x.description === label)?.id ?? r.json.issues[0].id, i + 1, v.date]);
}
const bin = made.slice(-2).map((m) => m[0]);
const d = await rpc(U.admin, "delete_maintenance_records", { p_issue_ids: bin }); if (d.status >= 300) throw new Error(JSON.stringify(d.json));
// fixed ids and dates so two databases can be compared; visits 5 and 6 lose their creator like the old production records
sqlNoTriggers(made.map(([id, n, date]) => `update issues set id=('00000000-0000-4000-8000-'||lpad('${n}',12,'0'))::uuid, created_at='${date}', edited_at=null where id='${id}'`).join("; ")
  + "; update issues set created_by=null where description like 'TEST visit 0005%' or description like 'TEST visit 0006%'"
  + "; update issues set jordan_reported_at=created_at where jordan_reported"
  + "; update device_vehicle_history h set assigned_at='2026-09-10T08:00:00Z' from vehicles v, device d where v.id=h.vehicle_id and d.id=h.device_id and d.imei='TEST-IMEI-REPEAT-B' and v.vehicle_number='TEST-VEH-0041'"
  + "; update device_vehicle_history h set unassigned_at='2026-12-12T08:00:00Z' from vehicles v, device d where v.id=h.vehicle_id and d.id=h.device_id and d.imei='TEST-IMEI-REPEAT-B' and v.vehicle_number='TEST-VEH-0041'"
  + "; update device_vehicle_history h set assigned_at='2026-12-12T08:00:00Z' from vehicles v, device d where v.id=h.vehicle_id and d.id=h.device_id and d.imei='TEST-IMEI-REPEAT-B' and v.vehicle_number='TEST-VEH-0042'");
console.log(`accounts=3 records=${sql("select count(*) from issues")} active=${sql("select count(*) from issues where deleted_at is null")} devices=${sql("select count(*) from device")} vehicles=${sql("select count(*) from vehicles")} rows per device in storage: max ${sql("select max(c) from (select count(*) c from storage group by device_id) x")}`);
