import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOT_RECORDED,
  VisitFormError,
  buildVisitPayload,
  closureLabel,
  emptyVisitForm,
  formFromSavedVisit,
  formatReading,
  storageSetupLabel,
  isVisitsV2Enabled,
  parseVisitRpcError,
  visitEditAccess,
} from "./visit-model";

test("feature switch is off unless explicitly enabled", () => {
  assert.equal(isVisitsV2Enabled(undefined), false);
  assert.equal(isVisitsV2Enabled(""), false);
  assert.equal(isVisitsV2Enabled("0"), false);
  assert.equal(isVisitsV2Enabled("yes"), false);
  assert.equal(isVisitsV2Enabled("1"), true);
  assert.equal(isVisitsV2Enabled(" TRUE "), true);
});

test("missing readings show Not recorded, real values are kept", () => {
  assert.equal(formatReading(null), NOT_RECORDED);
  assert.equal(formatReading(undefined), NOT_RECORDED);
  assert.equal(formatReading("  "), NOT_RECORDED);
  assert.equal(formatReading(0), "0");
  assert.equal(formatReading("FW 1.2"), "FW 1.2");
});

test("administrative and 30-day closures never read as resolved", () => {
  assert.match(closureLabel("administrative")!, /not resolved/);
  assert.match(closureLabel("auto_monitoring")!, /not resolved/);
  assert.equal(closureLabel(null), null);
});

test("database error prefixes are mapped", () => {
  assert.deepEqual(parseVisitRpcError("UNKNOWN_IMEI: no device"), { kind: "unknown_imei", text: "no device" });
  assert.equal(parseVisitRpcError("FORBIDDEN: not yours").kind, "forbidden");
  assert.equal(parseVisitRpcError("VALIDATION: bad\nline2").text, "bad\nline2");
  assert.equal(parseVisitRpcError("permission denied for function x").kind, "forbidden");
  assert.equal(parseVisitRpcError("boom").kind, "other");
});

test("create requires IMEI and the Jordan answer only", () => {
  const f = emptyVisitForm();
  assert.throws(() => buildVisitPayload(f, "create"), VisitFormError);
  f.imei = " 3567 ";
  assert.throws(() => buildVisitPayload(f, "create"), /Jordan/);
  f.isJordan = "no";
  const p = buildVisitPayload(f, "create");
  assert.equal(p.imei, "3567");
  assert.equal(p.is_jordan, false);
  assert.equal(p.general_note, null);
  assert.deepEqual(p.snapshot, {});
  assert.equal("jordan" in p, false);
});

test("update never sends IMEI or the Jordan flag", () => {
  const f = emptyVisitForm();
  f.imei = "1";
  f.isJordan = "yes";
  const p = buildVisitPayload(f, "update");
  assert.equal("imei" in p, false);
  assert.equal("is_jordan" in p, false);
  assert.ok("jordan" in p);
});

test("storage numbers are validated; empty drives are omitted", () => {
  const f = emptyVisitForm();
  f.imei = "1";
  f.isJordan = "no";
  f.storage.os.power_on_hours = "-3";
  assert.throws(() => buildVisitPayload(f, "create"), /0 or more/);
  f.storage.os.power_on_hours = "120";
  const p = buildVisitPayload(f, "create");
  assert.deepEqual(p.storage, [{ drive_role: "os", power_on_hours: 120 }]);
});

test("New/Used is not sent for SIM, Antenna and Entire MNVR", () => {
  const f = emptyVisitForm();
  f.imei = "1";
  f.isJordan = "no";
  const base = { new_part_model: "", new_serial: "S1", new_imei: "", new_sim_number: "" };
  f.replacements = [
    { key: "sim_modem", part_condition: "new", ...base, new_sim_number: "0791" },
    { key: "antenna", part_condition: "used", ...base },
    { key: "entire_mnvr", part_condition: "new", ...base, new_imei: "999" },
    { key: "motherboard", part_condition: "used", ...base },
  ];
  const r = buildVisitPayload(f, "create").replacements as Record<string, unknown>[];
  assert.equal(r[0].part_condition, undefined);
  assert.equal(r[0].new_sim_number, "0791");
  assert.equal(r[1].part_condition, undefined);
  assert.deepEqual(r[2], { replacement_kind: "entire_mnvr", new_serial: "S1", new_imei: "999" });
  assert.equal(r[3].part_condition, "used");
});

test("SSD issue and partition issue are separate entries", () => {
  const f = emptyVisitForm();
  f.imei = "1";
  f.isJordan = "no";
  f.issues["ssd_storage/ssd"] = { ...f.issues["ssd_storage/ssd"], enabled: true, issue: "bad", ssd_error_detail: "CRC", other_component_text: "", affected_partition: "x", partition_condition: "", previous_issue_id: "" };
  f.issues["ssd_storage/partition"] = { enabled: true, issue: "", other_component_text: "", ssd_error_detail: "", affected_partition: "D:", partition_condition: "RAW", previous_issue_id: "" };
  const issues = buildVisitPayload(f, "create").issues as Record<string, unknown>[];
  assert.deepEqual(issues, [
    { component: "ssd_storage", issue_slot: "ssd", issue: "bad", ssd_error_detail: "CRC" },
    { component: "ssd_storage", issue_slot: "partition", affected_partition: "D:", partition_condition: "RAW" },
  ]);
});

const now = new Date("2026-12-25T12:00:00Z");
const visit = { technician_id: "t1", is_jordan: false, status: "resolved" as const, edit_window_ends_at: "2026-12-25T13:00:00Z", monitoring_ends_at: null as string | null, deleted_at: null };

test("edit hints follow the server rules", () => {
  assert.equal(visitEditAccess({ isAdmin: false, userId: "t1", visit, exceptions: [], now }).canEdit, true);
  assert.equal(visitEditAccess({ isAdmin: false, userId: "t2", visit, exceptions: [], now }).canEdit, false);
  const expired = { ...visit, edit_window_ends_at: "2026-12-25T11:00:00Z" };
  assert.equal(visitEditAccess({ isAdmin: false, userId: "t1", visit: expired, exceptions: [], now }).canEdit, false);
  const exc = [{ technician_id: "t1", expires_at: "2026-12-25T20:00:00Z", revoked_at: null }];
  assert.equal(visitEditAccess({ isAdmin: false, userId: "t1", visit: expired, exceptions: exc, now }).canEdit, true);
  assert.equal(visitEditAccess({ isAdmin: false, userId: "t2", visit: expired, exceptions: exc, now }).canEdit, false);
  assert.equal(visitEditAccess({ isAdmin: true, userId: "a", visit: expired, exceptions: [], now }).canEdit, true);
  assert.equal(visitEditAccess({ isAdmin: true, userId: "a", visit: { ...visit, deleted_at: "x" }, exceptions: [], now }).canEdit, false);
  const jordan = { ...visit, is_jordan: true, status: "monitoring" as const, edit_window_ends_at: null };
  const ends = (monitoring_ends_at: string) => visitEditAccess({ isAdmin: false, userId: "t1", visit: { ...jordan, monitoring_ends_at }, exceptions: [], now }).canEdit;
  assert.equal(ends("2026-12-25T13:00:00Z"), true);
  assert.equal(ends("2026-12-25T11:00:00Z"), false);
});

test("saved visit round-trips into the same payload", () => {
  const f = formFromSavedVisit({
    visit: { is_jordan: false, general_note: "n", visit_kind: "on_site", updated_at: "2027-01-02T06:00:00.123456+00:00" },
    device: { imei: "123" },
    vehicle: { vehicle_number: "AB-1" },
    snapshot: { motherboard_serial: "M1" },
    storage: [{ drive_role: "os", power_on_hours: 5, waf: "1.2", bootable: "yes" }],
    issues: [{ component: { code: "ssd_storage" }, issue_slot: "partition", affected_partition: "D:" }],
    actions: [{ action_type: { code: "other" }, other_text: "x" }],
    repaired: [{ component: { code: "motherboard" } }],
    replacements: [],
    jordan: null,
  });
  const p = buildVisitPayload(f, "update");
  assert.equal(p.vehicle_number, "AB-1");
  assert.equal(p.general_note, "n");
  assert.deepEqual(p.snapshot, { motherboard_serial: "M1" });
  // Readings without a field in the form go back unchanged.
  assert.deepEqual(p.storage, [{ drive_role: "os", bootable: "yes", waf: "1.2", power_on_hours: 5 }]);
  assert.equal(p.loaded_updated_at, "2027-01-02T06:00:00.123456+00:00");
  assert.deepEqual(p.issues, [{ component: "ssd_storage", issue_slot: "partition", affected_partition: "D:" }]);
  assert.deepEqual(p.actions, [{ action: "other", other_text: "x" }]);
  assert.deepEqual(p.repaired_components, ["motherboard"]);
});

test("the V3 storage choice is dropped once the platform is not V3", () => {
  const f = emptyVisitForm();
  f.imei = "TEST-1";
  f.isJordan = "no";
  f.snapshot.platform = "V3";
  f.snapshot.v3_storage_config = "emmc_ssd";
  assert.equal((buildVisitPayload(f, "create").snapshot as Record<string, unknown>).v3_storage_config, "emmc_ssd");
  f.snapshot.platform = "V1";
  assert.equal("v3_storage_config" in (buildVisitPayload(f, "create").snapshot as Record<string, unknown>), false);
});

test("a stored storage setup is shown by its name, other values unchanged", () => {
  assert.equal(storageSetupLabel("ssd128_msata"), "SSD 128 + mSATA");
  assert.equal(storageSetupLabel("something else"), "something else");
  assert.equal(storageSetupLabel(null), null);
});
