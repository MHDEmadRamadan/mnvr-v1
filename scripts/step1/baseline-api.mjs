// Reads every list, filter, sort, suggestion, KPI and analytics result and writes them to a file. Changes nothing. LOCAL ONLY.
// Usage: API_URL ANON_KEY SERVICE_ROLE_KEY DB_URL APP_URL  node baseline-api.mjs <out.json>
import { writeFileSync } from "node:fs";
import { http, login, rpc, sql } from "./lib.mjs";
const APP = process.env.APP_URL, U = { tech1: await login("tech1"), admin: await login("admin") };
const known = new Map(sql("select id||'='||email from profiles").split("\n").map((l) => l.split("=")));
const mask = (o) => JSON.parse(JSON.stringify(o).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => u.startsWith("00000000") ? u : known.get(u) ?? "<id>").replace(/"generatedAt":"[^"]*"/g, '"generatedAt":"<now>"'));
const out = {}, short = (id) => Number(id.slice(-12));
const page = async (u, f, key = "created_at", asc = false, limit = 200, offset = 0) => { const r = await rpc(u, "page_filtered_issues", { p_filters: f, p_limit: limit, p_offset: offset, p_sort_key: key, p_sort_asc: asc }); if (r.status !== 200) return { error: r.json.message }; return { total: r.json[0]?.total_count ?? 0, visits: r.json.map((x) => short(x.id)) }; };
const F = { globalSearch: ["0031", "repeat-a", "No boot", "zzz"], issueType: ["SSD", ["SSD", "PMM"]], motherboardIssue: ["No boot"], pmmIssue: ["No charge"], ssdIssue: ["Bad sectors"], otherIssue: ["x"], deviceImei: ["TEST-IMEI-REPEAT-A"], deviceTickets: ["5008"], vehicleNumber: ["TEST-VEH-0031", "TEST-VEH-0042"], softwareVersion: ["4.2.3"], pmmSoftware: ["2.05"], flespiStatus: ["Online"], screenStatus: ["Dead"], dotmatrixStatus: ["OK"], motherboardType: ["V2"], pmmType: ["PMM-A"], ssdType: ["Samsung", "Kingston"], ssd: ["NEW"], motherboard: ["NEW"], sataCable: ["USED"], imeiChanged: ["x"], simChanged: ["x"], createdBy: ["Technician One"], editedBy: ["TEST"], createdFrom: ["2026-11-01"], createdTo: ["2026-10-10"], sshStatus: [true, false], diskHealth: [true, false], deviceChanged: [true, false], pmmReplaced: [true, false], jordanReported: [true, false], jordanReviewedBy: ["TEST Reviewer"], powerOnHoursMin: [2500], powerOnHoursMax: [0, 1000], powerCyclesMin: [100], powerCyclesMax: [80], powerOffCountMin: [20], powerOffCountMax: [10], lifetimeMin: [90], lifetimeMax: [0], criticalOnly: [true] };
out.filters = {}; for (const [k, vs] of Object.entries(F)) for (const v of vs) out.filters[`${k}=${v}`] = await page(U.tech1, { [k]: v });
out.filters["combined: issueType=SSD + diskHealth=true + createdFrom"] = await page(U.tech1, { issueType: "SSD", diskHealth: true, createdFrom: "2026-10-05" });
out.recycleBin = await page(U.admin, { recycleBinOnly: true }, "deleted_at");
out.sorts = {}; for (const k of ["created_at", "edited_at", "issue_type", "motherboard_issue", "pmm_issue", "ssd_issue", "other_issue", "description", "imei", "tickets", "vehicle_number", "flespi_status", "screen_status", "repeat_count"]) for (const a of [true, false]) out.sorts[`${k} ${a ? "asc" : "desc"}`] = await page(U.tech1, {}, k, a);
out.paging = [await page(U.tech1, {}, "created_at", false, 10, 0), await page(U.tech1, {}, "created_at", false, 10, 10), await page(U.tech1, {}, "created_at", false, 10, 20)];
out.kpis = {}; for (const [n, f] of [["all", {}], ["SSD", { issueType: "SSD" }], ["repeat A", { deviceImei: "TEST-IMEI-REPEAT-A" }]]) out.kpis[n] = (await rpc(U.tech1, "issue_dashboard_kpis", { p_filters: f })).json;
const app = (p, u) => http("GET", p, { token: u?.token, base: APP });
out.suggestions = (await app("/api/form-suggestions", U.tech1)).json;
out.analytics = {}; for (const r of ["command-center", "investigation", "reliability", "jordan", "employees"]) { const x = await app(`/api/analytics/${r}?filters=%7B%7D`, U.admin); out.analytics[r] = { status: x.status, body: mask(x.json) }; }
const drill = encodeURIComponent(JSON.stringify({ title: "All", breadcrumb: [], filters: {} }));
out.analytics.query = mask((await app(`/api/analytics/query?drill=${drill}&page=1&pageSize=100`, U.admin)).json);
out.analytics.exportCsv = (await app(`/api/analytics/export?drill=${drill}&format=csv`, U.admin)).json;
out.access = {}; for (const [n, u] of [["technician", U.tech1], ["signed out", null]]) for (const p of ["/api/analytics/query?drill=" + drill, "/api/analytics/export?drill=" + drill, "/api/admin/users", "/api/form-suggestions"]) out.access[`${n} ${p.split("?")[0]}`] = (await app(p, u)).status;
// raw stored values, so any later change to a reading, date or vehicle is visible field by field
out.stored = JSON.parse(sql(`select json_agg(x order by x->>'imei') from (select jsonb_build_object('imei',d.imei,'ticket',d.tickets,'vehicle',v.vehicle_number,
 'status',(select jsonb_agg(to_jsonb(s)-'id'-'device_id'-'created_at') from device_status s where s.device_id=d.id),'hardware',(select jsonb_agg(to_jsonb(s)-'id'-'device_id'-'created_at') from hardware s where s.device_id=d.id),
 'storage',(select jsonb_agg(to_jsonb(s)-'id'-'device_id'-'created_at') from storage s where s.device_id=d.id),'replacements',(select jsonb_agg(to_jsonb(s)-'id'-'device_id'-'created_at') from replacements s where s.device_id=d.id),
 'issues',(select jsonb_agg(jsonb_build_object('n',right(i.id::text,4),'created',i.created_at,'edited',i.edited_at,'type',i.issue_type,'desc',i.description,'repeat',i.repeat_count,'jordan',i.jordan_reported,'url',i.jordan_report_url,'deleted',i.deleted_at is not null,'has_creator',i.created_by is not null) order by i.id) from issues i where i.device_id=d.id)) x from device d join vehicles v on v.id=d.vehicle_id) t`));
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
const bad = Object.entries({ ...out.filters, ...out.sorts }).filter(([, v]) => v.error);
console.log(`filters=${Object.keys(out.filters).length} sorts=${Object.keys(out.sorts).length} errors=${bad.length}`, bad.slice(0, 5), JSON.stringify(out.access), JSON.stringify(out.kpis.all), Object.entries(out.analytics).map(([k, v]) => k + ":" + (v.status ?? "ok")).join(" "));
