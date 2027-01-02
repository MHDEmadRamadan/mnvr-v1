import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  issueToMaintenanceForm,
  issueToMaintenanceUpdate,
  mapIssueFromRow,
  maintenanceUpdateToRpcPayload,
  type IssueRowWithRelations,
} from "@/lib/issues-mapper";
import {
  deepSanitizeMaintenanceRpcPayload,
  mergeConfirmationRequests,
  toMaintenanceRpcError,
  VehicleConfirmationError,
} from "@/lib/maintenance-record-rpc";
import { validateMaintenanceRecordForm } from "@/lib/maintenance-record-schema";
import { emptyMaintenanceRecordForm } from "@/types/maintenance-record";
import { editRefusal } from "@/lib/issues/edit-permission";
import { defaultFilterState, normalizeIssuesFilterState, toIssueQueryFilters } from "@/lib/issue-filters";
import { issueQueryFiltersToRpcPayload } from "@/lib/issues/filter-rpc";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const storage = (n: number, issueId: string | null, hours: number, createdAt: string) => ({
  id: id(n), issue_id: issueId, ssd_type: "Kingston", disk_health: true, power_on_hours: hours, power_cycles: null,
  power_off: 0, lifetime: null, summary_ssd: null, description: null, created_at: createdAt,
});
const row = (extra: Partial<IssueRowWithRelations> = {}): IssueRowWithRelations => ({
  id: id(1), device_id: id(2), issue_type: "SSD", motherboard_issue: "", pmm_issue: "", ssd_issue: "", other_issue: "",
  description: "", created_at: "2026-09-05T08:00:00Z",
  record_vehicle: { id: id(3), vehicle_number: "TEST-1", description: null },
  device: {
    id: id(2), imei: "TEST-IMEI", description: null, tickets: null,
    vehicle: { id: id(4), vehicle_number: "TEST-2", description: null },
    storage: [storage(11, id(1), 41000, "2026-09-05T08:00:00Z"), storage(12, id(9), 900, "2026-12-10T08:00:00Z")],
  },
  storage: [storage(11, id(1), 41000, "2026-09-05T08:00:00Z")],
  ...extra,
});

describe("readings and vehicle of one visit", () => {
  it("shows the record's own readings and vehicle, not the device's latest", () => {
    const issue = mapIssueFromRow(row());
    assert.equal(issue.powerOnHours, 41000);
    assert.equal(issue.vehicleNumber, "TEST-1");
    assert.deepEqual(issue.unknownSections, []);
  });

  it("keeps a missing reading empty and a recorded 0 as 0", () => {
    const issue = mapIssueFromRow(row());
    assert.equal(issue.powerCycles, null);
    assert.equal(issue.powerOffCount, 0);
    assert.equal(issue.sshStatus, null);
    assert.equal(issue.deviceChanged, null);
  });

  it("marks shared readings as unknown and never copies them into the edit form", () => {
    const base = row();
    const issue = mapIssueFromRow(
      row({ storage: [], device: { ...base.device!, storage: [{ ...storage(13, null, 500, "2026-09-05T08:00:00Z"), description: "SSD reseated" }] } }),
    );
    assert.deepEqual(issue.unknownSections, ["storage"]);
    assert.equal(issue.powerOnHours, null);
    assert.equal(issue.storageId, null);
    assert.equal(issue.sharedReadings?.powerOnHours, 500);
    assert.equal(issue.sharedReadings?.storageDescription, "SSD reseated");
    assert.equal(issue.storageDescription, null);
    const form = issueToMaintenanceForm(issue);
    assert.equal(form.powerOnHours, null);
    assert.equal(form.diskHealth, null);
  });

  it("another visit's rows do not make a record unknown", () => {
    const issue = mapIssueFromRow(row({ storage: [] }));
    assert.deepEqual(issue.unknownSections, []);
    assert.equal(issue.powerOnHours, null);
  });

  it("sends empty readings as null, 0 as 0 and No as false", () => {
    const issue = mapIssueFromRow(row());
    const form = { ...issueToMaintenanceForm(issue), sshStatus: false };
    const raw = maintenanceUpdateToRpcPayload(issueToMaintenanceUpdate(issue, form));
    const payload = deepSanitizeMaintenanceRpcPayload(raw, "update_maintenance_record");
    assert.equal(payload.power_cycles, null);
    assert.equal(payload.power_off, 0);
    assert.equal(payload.ssh_status, false);
    assert.equal(payload.disk_health, true);
    assert.equal(payload.records_missing_readings, true);
    assert.equal(payload.confirm_new_vehicle, false);
    assert.equal(payload.confirm_move_from, "");
  });

  it("validates a new form with no readings", () => {
    const result = validateMaintenanceRecordForm({
      ...emptyMaintenanceRecordForm(), vehicleNumber: "TEST-1", imei: "TEST-IMEI", issueType: "SSD",
    });
    assert.ok(result.success);
    assert.equal(result.data.diskHealth, null);
    assert.equal(result.data.lifetime, null);
  });
});

describe("toMaintenanceRpcError", () => {
  it("turns a vehicle question into its requests", () => {
    const error = toMaintenanceRpcError({
      message: "CONFIRM:Please confirm before saving.",
      details: '[{"kind":"new_vehicle","vehicle":"TEST-9"}]',
    });
    assert.ok(error instanceof VehicleConfirmationError);
    assert.equal(error.requests[0].kind, "new_vehicle");
  });

  it("removes the internal code from other messages", () => {
    assert.equal(toMaintenanceRpcError({ message: "FORBIDDEN:Not yours" }).message, "Not yours");
    assert.equal(toMaintenanceRpcError({ message: "network down" }).message, "network down");
  });
});

describe("editRefusal", () => {
  it("lets Admins edit, and technicians only their own records", () => {
    assert.equal(editRefusal({ createdById: null }, { isAdmin: true, userId: "a" }), null);
    assert.equal(editRefusal({ createdById: "a" }, { isAdmin: false, userId: "a" }), null);
    assert.match(editRefusal({ createdById: "b" }, { isAdmin: false, userId: "a" }) ?? "", /you created/);
    assert.match(editRefusal({ createdById: null }, { isAdmin: false, userId: "a" }) ?? "", /Only an Admin/);
  });
});

describe("Not recorded filter", () => {
  it("is kept for readings and dropped for other yes/no filters", () => {
    const state = normalizeIssuesFilterState({
      ...defaultFilterState(), diskHealth: "notRecorded", deviceChanged: "notRecorded" as never,
    });
    assert.equal(state.diskHealth, "notRecorded");
    assert.equal(state.deviceChanged, "");
    const payload = issueQueryFiltersToRpcPayload(toIssueQueryFilters(state));
    assert.deepEqual(payload, { diskHealth: "notRecorded" });
  });
});

describe("vehicle questions asked more than once", () => {
  const add = { kind: "new_vehicle", vehicle: "TEST-9" } as const;
  const move = (from: string) => ({ kind: "move_device", vehicle: "TEST-9", from_vehicle: from, from_vehicle_id: from }) as const;
  const only = { kind: "record_only", vehicle: "TEST-9", from_vehicle: "TEST-1" } as const;

  it("keeps the accepted answer when another question is asked again", () => {
    const next = mergeConfirmationRequests([add, move("A")], { new_vehicle: true, move_device: true }, [move("B")]);
    assert.deepEqual(next, { requests: [add, move("B")], confirmed: { new_vehicle: true } });
  });

  it("never keeps an unticked answer, or the opposite vehicle answer", () => {
    assert.deepEqual(mergeConfirmationRequests([add], {}, [move("A")]), { requests: [move("A")], confirmed: {} });
    assert.deepEqual(mergeConfirmationRequests([move("A")], { move_device: true }, [only]), { requests: [only], confirmed: {} });
  });
});
