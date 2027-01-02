import type { Issue, ReadingSection, SharedReadings } from "@/types/issue";
import type {
  MaintenanceRecordCreateInput,
  MaintenanceRecordFormValues,
  MaintenanceRecordUpdateInput,
} from "@/types/maintenance-record";
import type {
  ReplacementMotherboard,
  ReplacementSataCable,
  ReplacementSsd,
} from "@/types/replacements";
import {
  DEFAULT_REPLACEMENT_MOTHERBOARD,
  DEFAULT_REPLACEMENT_SATA_CABLE,
  DEFAULT_REPLACEMENT_SSD,
} from "@/types/replacements";
import { extractOptionalUuidString, extractUuidString } from "@/lib/maintenance-record-rpc";
import { coerceDbBoolean } from "@/lib/coerce-db-boolean";
import {
  dbReplacementValueToUi,
  formReplacementValueToDb,
} from "@/lib/replacements-value-mapper";
import { normalizeJiraTicketId } from "@/lib/jira-ticket";
import { normalizeJordanReportUrl } from "@/lib/jordan-report-url";

export type IssueRow = {
  id: string;
  device_id: string;
  issue_type: string | null;
  motherboard_issue: string | null;
  pmm_issue: string | null;
  ssd_issue: string | null;
  other_issue: string | null;
  description: string | null;
  created_at: string;
  repeat_count?: number | null;
  status?: "open" | "resolved" | null;
  created_by?: string | null;
  resolved_by?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  jordan_reported?: boolean | null;
  visit_status?: string | null;
  edit_window_ends_at?: string | null;
  monitoring_ends_at?: string | null;
  closed_at?: string | null;
  closure_type?: string | null;
  closure_reason?: string | null;
  edit_exception_ends_at?: string | null;
  jordan_reviewed_by?: string | null;
  jordan_reported_at?: string | null;
  jordan_report_note?: string | null;
  jordan_report_url?: string | null;
  created_by_profile?: ProfileJoin | ProfileJoin[] | null;
  resolved_by_profile?: ProfileJoin | ProfileJoin[] | null;
  deleted_by_profile?: ProfileJoin | ProfileJoin[] | null;
};

type ProfileJoin = {
  full_name: string | null;
  email: string | null;
} | null;

type VehicleJoin = {
  id: string;
  vehicle_number: string | null;
  description: string | null;
} | null;

type DeviceStatusRow = {
  id: string;
  issue_id?: string | null;
  software_version: string | null;
  flespi_status: string | null;
  screen_status: string | null;
  dotmatrix_status: string | null;
  ssh_status: boolean | null;
  pmm_software: string | null;
  description: string | null;
  created_at: string;
};

type HardwareRow = {
  id: string;
  issue_id?: string | null;
  motherboard_type: string | null;
  pmm_type: string | null;
  description: string | null;
  created_at: string;
};

type StorageRow = {
  id: string;
  issue_id?: string | null;
  ssd_type: string | null;
  disk_health: boolean | null;
  power_on_hours: number | null;
  power_cycles: number | null;
  power_off: number | null;
  lifetime: number | null;
  summary_ssd: string | null;
  description: string | null;
  created_at: string;
};

type ReplacementsRow = {
  id: string;
  issue_id?: string | null;
  ssd: ReplacementSsd | null;
  motherboard: ReplacementMotherboard | null;
  sata_cable: ReplacementSataCable | null;
  /** @deprecated Legacy boolean columns — read fallback only */
  new_ssd?: boolean | null;
  new_motherboard?: boolean | null;
  new_sata_cable?: boolean | null;
  imei_changed: boolean | string | number | null;
  sim_changed: boolean | string | number | null;
  device_changed: boolean | string | null;
  pmm_replaced?: boolean | string | null;
  description: string | null;
  created_at: string;
};

function mapReplacementSsd(row: ReplacementsRow | null): ReplacementSsd | null {
  if (!row) return null;
  if (row.ssd) return row.ssd;
  if (row.new_ssd === true) return "NEW";
  if (row.new_ssd === false) return "No";
  return null;
}

function mapReplacementMotherboard(row: ReplacementsRow | null): ReplacementMotherboard | null {
  if (!row) return null;
  if (row.motherboard) return row.motherboard;
  if (row.new_motherboard === true) return "NEW";
  if (row.new_motherboard === false) return "No";
  return null;
}

function mapReplacementSataCable(row: ReplacementsRow | null): ReplacementSataCable | null {
  if (!row) return null;
  if (row.sata_cable) return row.sata_cable;
  if (row.new_sata_cable === true) return "NEW";
  if (row.new_sata_cable === false) return "No";
  return null;
}

type DeviceJoin = {
  id: string;
  imei: string | null;
  description: string | null;
  tickets: string | null;
  vehicle?: VehicleJoin | VehicleJoin[];
  device_status?: DeviceStatusRow | DeviceStatusRow[] | null;
  hardware?: HardwareRow | HardwareRow[] | null;
  storage?: StorageRow | StorageRow[] | null;
  replacements?: ReplacementsRow | ReplacementsRow[] | null;
} | null;

export type IssueRowWithRelations = IssueRow & {
  device?: DeviceJoin;
  /** Vehicle stored on the record itself. */
  record_vehicle?: VehicleJoin | VehicleJoin[];
  /** Readings saved with this record. */
  device_status?: DeviceStatusRow | DeviceStatusRow[] | null;
  hardware?: HardwareRow | HardwareRow[] | null;
  storage?: StorageRow | StorageRow[] | null;
  replacements?: ReplacementsRow | ReplacementsRow[] | null;
};

type WithCreatedAt = { created_at: string };

function pickLatest<T extends WithCreatedAt>(rows: T | T[] | null | undefined): T | null {
  if (!rows) return null;
  const list = Array.isArray(rows) ? rows : [rows];
  if (list.length === 0) return null;
  return list.reduce((latest, row) =>
    new Date(row.created_at).getTime() > new Date(latest.created_at).getTime() ? row : latest,
  );
}

/** Newest device-level row that belongs to no record. */
function pickShared<T extends WithCreatedAt & { issue_id?: string | null }>(
  rows: T | T[] | null | undefined,
): T | null {
  if (!rows) return null;
  return pickLatest((Array.isArray(rows) ? rows : [rows]).filter((row) => !row.issue_id));
}

function pickOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function str(value: string | null | undefined): string {
  return value ?? "";
}

function nullableStr(value: string | null | undefined): string | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  return value;
}

/** Display name for issue creator/editor; never exposes raw UUIDs. */
export function profileDisplayName(
  profile: ProfileJoin | null,
  userId: string | null | undefined,
): string | null {
  if (!userId) return null;
  const name =
    nullableStr(profile?.full_name ?? null) ?? nullableStr(profile?.email ?? null);
  return name ?? "Unknown User";
}

/** Safely read a UUID from a join row id field (string or mistaken `{ id }` object). */
function joinRowId(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  try {
    return extractUuidString(value, "relation_id");
  } catch {
    return null;
  }
}

function mapStatusReadings(status: DeviceStatusRow | null) {
  return {
    softwareVersion: nullableStr(status?.software_version ?? null),
    flespiStatus: nullableStr(status?.flespi_status ?? null),
    screenStatus: nullableStr(status?.screen_status ?? null),
    dotMatrixStatus: nullableStr(status?.dotmatrix_status ?? null),
    sshStatus: status?.ssh_status ?? null,
    pmmSoftware: nullableStr(status?.pmm_software ?? null),
    deviceStatusDescription: nullableStr(status?.description ?? null),
  };
}

function mapHardwareReadings(hardware: HardwareRow | null) {
  return {
    motherboardType: nullableStr(hardware?.motherboard_type ?? null),
    pmmType: nullableStr(hardware?.pmm_type ?? null),
    hardwareDescription: nullableStr(hardware?.description ?? null),
  };
}

function mapStorageReadings(storage: StorageRow | null) {
  return {
    ssdType: nullableStr(storage?.ssd_type ?? null),
    diskHealth: storage?.disk_health ?? null,
    powerOnHours: storage?.power_on_hours ?? null,
    powerCycles: storage?.power_cycles ?? null,
    powerOffCount: storage?.power_off ?? null,
    lifetime: storage?.lifetime ?? null,
    summarySsd: nullableStr(storage?.summary_ssd ?? null),
    storageDescription: nullableStr(storage?.description ?? null),
  };
}

function mapReplacementReadings(replacements: ReplacementsRow | null) {
  return {
    ssd: mapReplacementSsd(replacements),
    motherboard: mapReplacementMotherboard(replacements),
    sataCable: mapReplacementSataCable(replacements),
    imeiChanged: replacements?.imei_changed ?? null,
    simChanged: replacements?.sim_changed ?? null,
    deviceChanged: replacements ? coerceDbBoolean(replacements.device_changed) : null,
    pmmReplaced: replacements ? coerceDbBoolean(replacements.pmm_replaced) : null,
    replacementsDescription: nullableStr(replacements?.description ?? null),
  };
}

/** Sections without an own row while the device still has old rows that belong to no record. */
function readUnattributed(row: IssueRowWithRelations): {
  unknownSections: ReadingSection[];
  sharedReadings: SharedReadings | null;
} {
  const unknownSections: ReadingSection[] = [];
  let sharedReadings: SharedReadings | null = null;
  const add = (section: ReadingSection, readings: SharedReadings) => {
    unknownSections.push(section);
    sharedReadings = { ...sharedReadings, ...readings };
  };

  const status = pickShared(row.device?.device_status);
  if (!pickOne(row.device_status) && status) add("deviceStatus", mapStatusReadings(status));
  const hardware = pickShared(row.device?.hardware);
  if (!pickOne(row.hardware) && hardware) add("hardware", mapHardwareReadings(hardware));
  const storage = pickShared(row.device?.storage);
  if (!pickOne(row.storage) && storage) add("storage", mapStorageReadings(storage));
  const replacements = pickShared(row.device?.replacements);
  if (!pickOne(row.replacements) && replacements) add("replacements", mapReplacementReadings(replacements));

  return { unknownSections, sharedReadings };
}

export function mapIssueFromRow(row: IssueRowWithRelations): Issue {
  const device = row.device;
  const vehicle = pickOne(row.record_vehicle ?? null) ?? pickOne(device?.vehicle ?? null);
  const status = pickOne(row.device_status);
  const hardware = pickOne(row.hardware);
  const storage = pickOne(row.storage);
  const replacements = pickOne(row.replacements);
  const { unknownSections, sharedReadings } = readUnattributed(row);
  const creator = pickOne(row.created_by_profile ?? null);
  const editor = pickOne(row.resolved_by_profile ?? null);
  const deleter = pickOne(row.deleted_by_profile ?? null);

  return {
    id: extractUuidString(row.id, "issue.id"),
    deviceId: extractUuidString(row.device_id ?? device?.id, "device_id"),
    issueType: str(row.issue_type),
    motherboardIssue: str(row.motherboard_issue),
    pmmIssue: str(row.pmm_issue),
    ssdIssue: str(row.ssd_issue),
    otherIssue: str(row.other_issue),
    description: str(row.description),
    createdAt: row.created_at,
    repeatCount:
      typeof row.repeat_count === "number" && Number.isFinite(row.repeat_count)
        ? Math.max(1, Math.trunc(row.repeat_count))
        : 1,
    status: row.status === "resolved" ? "resolved" : "open",
    createdById: row.created_by ?? null,
    createdByName: profileDisplayName(creator, row.created_by),
    editedById: row.resolved_by ?? null,
    editedByName: profileDisplayName(editor, row.resolved_by),
    editedAt: row.edited_at ?? null,
    deletedAt: row.deleted_at ?? null,
    deletedById: row.deleted_by ?? null,
    deletedByName: profileDisplayName(deleter, row.deleted_by),
    vehicleId: joinRowId(vehicle?.id),
    vehicleNumber: nullableStr(vehicle?.vehicle_number ?? null),
    vehicleDescription: nullableStr(vehicle?.description ?? null),
    deviceImei: nullableStr(device?.imei ?? null),
    deviceDescription: nullableStr(device?.description ?? null),
    deviceTickets: (() => {
      const raw = nullableStr(device?.tickets ?? null);
      if (!raw) return null;
      const normalized = normalizeJiraTicketId(raw);
      return normalized || raw;
    })(),
    deviceStatusId: joinRowId(status?.id),
    ...mapStatusReadings(status),
    hardwareId: joinRowId(hardware?.id),
    ...mapHardwareReadings(hardware),
    storageId: joinRowId(storage?.id),
    ...mapStorageReadings(storage),
    replacementsId: joinRowId(replacements?.id),
    ...mapReplacementReadings(replacements),
    unknownSections,
    sharedReadings,
    visitStatus: (row.visit_status ?? null) as Issue["visitStatus"],
    editWindowEndsAt: row.edit_window_ends_at ?? null,
    monitoringEndsAt: row.monitoring_ends_at ?? null,
    closedAt: row.closed_at ?? null,
    closureType: (row.closure_type ?? null) as Issue["closureType"],
    closureReason: nullableStr(row.closure_reason ?? null),
    editExceptionEndsAt: row.edit_exception_ends_at ?? null,
    jordanReported: coerceDbBoolean(row.jordan_reported),
    jordanReviewedBy: nullableStr(row.jordan_reviewed_by ?? null),
    jordanReportedAt: row.jordan_reported_at ?? null,
    jordanReportNote: nullableStr(row.jordan_report_note ?? null),
    jordanReportUrl: nullableStr(row.jordan_report_url ?? null),
  };
}

export function issueToMaintenanceForm(issue: Issue): MaintenanceRecordFormValues {
  return {
    vehicleNumber: issue.vehicleNumber ?? "",
    vehicleDescription: issue.vehicleDescription ?? "",
    imei: issue.deviceImei ?? "",
    deviceDescription: issue.deviceDescription ?? "",
    deviceTickets: normalizeJiraTicketId(issue.deviceTickets) || (issue.deviceTickets ?? ""),
    softwareVersion: issue.softwareVersion ?? "",
    flespiStatus: issue.flespiStatus ?? "",
    screenStatus: issue.screenStatus ?? "",
    dotmatrixStatus: issue.dotMatrixStatus ?? "",
    sshStatus: issue.sshStatus ?? null,
    pmmSoftware: issue.pmmSoftware ?? "",
    deviceStatusDescription: issue.deviceStatusDescription ?? "",
    motherboardType: issue.motherboardType ?? "",
    pmmType: issue.pmmType ?? "",
    hardwareDescription: issue.hardwareDescription ?? "",
    ssdType: issue.ssdType ?? "",
    diskHealth: issue.diskHealth ?? null,
    powerOnHours: issue.powerOnHours ?? null,
    powerCycles: issue.powerCycles ?? null,
    powerOff: issue.powerOffCount ?? null,
    lifetime: issue.lifetime ?? null,
    summarySsd: issue.summarySsd ?? "",
    storageDescription: issue.storageDescription ?? "",
    ssd: issue.ssd ?? DEFAULT_REPLACEMENT_SSD,
    motherboard: issue.motherboard ?? DEFAULT_REPLACEMENT_MOTHERBOARD,
    sataCable: issue.sataCable ?? DEFAULT_REPLACEMENT_SATA_CABLE,
    imeiChanged: dbReplacementValueToUi(issue.imeiChanged, "imei_changed"),
    simChanged: dbReplacementValueToUi(issue.simChanged, "sim_changed"),
    deviceChanged: coerceDbBoolean(issue.deviceChanged),
    pmmReplaced: coerceDbBoolean(issue.pmmReplaced),
    replacementsDescription: issue.replacementsDescription ?? "",
    issueType: issue.issueType ?? "",
    motherboardIssue: issue.motherboardIssue ?? "",
    pmmIssue: issue.pmmIssue ?? "",
    ssdIssue: issue.ssdIssue ?? "",
    otherIssue: issue.otherIssue ?? "",
    issueDescription: issue.description ?? "",
    jordanReported: coerceDbBoolean(issue.jordanReported),
    jordanReviewedBy: issue.jordanReviewedBy ?? "",
    jordanReportNote: issue.jordanReportNote ?? "",
    jordanReportUrl: issue.jordanReportUrl ?? "",
  };
}

export function issueToMaintenanceUpdate(
  issue: Issue,
  formOverrides?: MaintenanceRecordFormValues,
): MaintenanceRecordUpdateInput {
  const form = formOverrides ?? issueToMaintenanceForm(issue);
  return {
    ...form,
    issueId: extractUuidString(issue.id, "issueId"),
    vehicleId: extractUuidString(issue.vehicleId, "vehicleId"),
    deviceId: extractUuidString(issue.deviceId, "deviceId"),
    deviceStatusId: issue.deviceStatusId ? extractUuidString(issue.deviceStatusId, "deviceStatusId") : null,
    hardwareId: issue.hardwareId ? extractUuidString(issue.hardwareId, "hardwareId") : null,
    storageId: issue.storageId ? extractUuidString(issue.storageId, "storageId") : null,
    replacementsId: issue.replacementsId ? extractUuidString(issue.replacementsId, "replacementsId") : null,
  };
}

type RpcPayload = Record<string, string | boolean | number | null>;

export function maintenanceFormToRpcPayload(input: MaintenanceRecordCreateInput): RpcPayload {
  return {
    vehicle_number: input.vehicleNumber,
    vehicle_description: input.vehicleDescription,
    imei: input.imei,
    device_description: input.deviceDescription,
    device_tickets: normalizeJiraTicketId(input.deviceTickets),
    software_version: input.softwareVersion,
    flespi_status: input.flespiStatus,
    screen_status: input.screenStatus,
    dotmatrix_status: input.dotmatrixStatus,
    ssh_status: input.sshStatus,
    pmm_software: input.pmmSoftware.trim(),
    device_status_description: input.deviceStatusDescription,
    motherboard_type: input.motherboardType,
    pmm_type: input.pmmType,
    hardware_description: input.hardwareDescription,
    ssd_type: input.ssdType,
    disk_health: input.diskHealth,
    power_on_hours: input.powerOnHours,
    power_cycles: input.powerCycles,
    power_off: input.powerOff,
    lifetime: input.lifetime,
    summary_ssd: input.summarySsd,
    storage_description: input.storageDescription,
    ssd: input.ssd,
    motherboard: input.motherboard,
    sata_cable: input.sataCable,
    imei_changed: formReplacementValueToDb(input.imeiChanged, "imei_changed"),
    sim_changed: formReplacementValueToDb(input.simChanged, "sim_changed"),
    device_changed: coerceDbBoolean(input.deviceChanged),
    pmm_replaced: coerceDbBoolean(input.pmmReplaced),
    replacements_description: input.replacementsDescription,
    issue_type: input.issueType,
    motherboard_issue: input.motherboardIssue,
    pmm_issue: input.pmmIssue,
    ssd_issue: input.ssdIssue,
    other_issue: input.otherIssue,
    issue_description: input.issueDescription,
    jordan_reported: coerceDbBoolean(input.jordanReported),
    jordan_reviewed_by: input.jordanReported ? input.jordanReviewedBy.trim() : "",
    jordan_report_note: input.jordanReported ? input.jordanReportNote.trim() : "",
    jordan_report_url: input.jordanReported ? normalizeJordanReportUrl(input.jordanReportUrl) : "",
    // Tells the database that an empty reading means "Not recorded" (older app versions send No / 0).
    records_missing_readings: true,
    confirm_new_vehicle: input.confirmNewVehicle === true,
    confirm_move_from: input.confirmMoveFrom ?? "",
    confirm_record_only: input.confirmRecordOnly === true,
  };
}

export function maintenanceUpdateToRpcPayload(input: MaintenanceRecordUpdateInput): RpcPayload {
  return {
    ...maintenanceFormToRpcPayload(input),
    issue_id: extractUuidString(input.issueId, "issue_id"),
    vehicle_id: extractUuidString(input.vehicleId, "vehicle_id"),
    device_id: extractUuidString(input.deviceId, "device_id"),
    device_status_id: extractOptionalUuidString(input.deviceStatusId, "device_status_id"),
    hardware_id: extractOptionalUuidString(input.hardwareId, "hardware_id"),
    storage_id: extractOptionalUuidString(input.storageId, "storage_id"),
    replacements_id: extractOptionalUuidString(input.replacementsId, "replacements_id"),
  };
}



