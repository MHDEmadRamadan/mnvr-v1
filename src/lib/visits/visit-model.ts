/**
 * Visit-centric maintenance (VC-5): pure helpers shared by the new Visits screens.
 *
 * The database functions (create_visit, update_visit, lifecycle functions) are the
 * authority for every rule. Anything here that decides what to *show* (for example
 * whether an Edit button appears) is a convenience only; the server re-checks.
 */

export const NOT_RECORDED = "Not recorded";

/** The new Visits screens stay hidden unless NEXT_PUBLIC_VISITS_V2 is "1" or "true". */
export function isVisitsV2Enabled(value: string | undefined = process.env.NEXT_PUBLIC_VISITS_V2): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
}

/** A reading that was not recorded (NULL) is shown as "Not recorded" — never guessed. */
export function formatReading(value: unknown): string {
  if (value === null || value === undefined) return NOT_RECORDED;
  if (typeof value === "string" && value.trim() === "") return NOT_RECORDED;
  return String(value);
}

/** What the stored storage setups are called on screen. */
export const V3_STORAGE_SETUPS = { emmc_ssd: "eMMC + SSD", ssd128_msata: "SSD 128 + mSATA", emmc_msata: "eMMC + mSATA" } as const;

export function storageSetupLabel(value: unknown): unknown {
  return V3_STORAGE_SETUPS[value as keyof typeof V3_STORAGE_SETUPS] ?? value;
}

export type VisitStatus = "monitoring" | "resolved" | "closed";

export function statusLabel(status: VisitStatus | string): string {
  switch (status) {
    case "monitoring":
      return "Monitoring";
    case "resolved":
      return "Resolved";
    case "closed":
      return "Closed";
    default:
      return String(status);
  }
}

export function closureLabel(closureType: string | null | undefined): string | null {
  switch (closureType) {
    case "auto_edit_window":
      return "Closed automatically after 24 hours";
    case "manual":
      return "Closed by Admin";
    case "auto_monitoring":
      return "Closed automatically after 30 days in Monitoring (not resolved)";
    case "administrative":
      return "Closed administratively (not resolved)";
    default:
      return null;
  }
}

export type VisitRpcErrorKind = "auth" | "forbidden" | "validation" | "not_found" | "unknown_imei" | "other";

/** Maps "PREFIX:message" errors raised by the database functions. */
export function parseVisitRpcError(message: string | null | undefined): { kind: VisitRpcErrorKind; text: string } {
  const raw = (message ?? "").trim();
  const m = /^(AUTH|FORBIDDEN|VALIDATION|NOT_FOUND|UNKNOWN_IMEI):\s*([\s\S]*)$/.exec(raw);
  if (!m) {
    if (/permission denied/i.test(raw)) return { kind: "forbidden", text: "You do not have permission for this action." };
    return { kind: "other", text: raw || "Something went wrong." };
  }
  const kinds: Record<string, VisitRpcErrorKind> = {
    AUTH: "auth",
    FORBIDDEN: "forbidden",
    VALIDATION: "validation",
    NOT_FOUND: "not_found",
    UNKNOWN_IMEI: "unknown_imei",
  };
  return { kind: kinds[m[1]], text: m[2].trim() };
}

// ---------------------------------------------------------------------------
// Form state <-> function payload
// ---------------------------------------------------------------------------

export const SNAPSHOT_FIELDS = [
  ["platform", "Platform"],
  ["v3_storage_config", "V3 storage configuration"],
  ["software_version", "Software version"],
  ["motherboard_model", "Motherboard model"],
  ["motherboard_serial", "Motherboard serial"],
  ["pmm_hw_revision", "PMM hardware revision"],
  ["pmm_serial", "PMM serial"],
  ["sim_number", "SIM number"],
  ["screen_status", "Screen status"],
  ["dotmatrix_status", "Dot-matrix status"],
  ["flespi_status", "Flespi status"],
  ["ssh_status", "SSH status"],
] as const;
export type SnapshotField = (typeof SNAPSHOT_FIELDS)[number][0];

export const STORAGE_FIELDS = [
  ["drive_type", "Drive type"],
  ["model", "Model"],
  ["serial_number", "Serial number"],
  ["firmware", "Firmware"],
  ["disk_health", "Disk health"],
  ["power_on_hours", "Power-on hours"],
  ["power_cycles", "Power cycles"],
  ["power_loss", "Power loss count"],
  ["lifetime_remaining", "Lifetime remaining"],
  ["smart_summary", "SMART summary"],
] as const;
export type StorageField = (typeof STORAGE_FIELDS)[number][0];
/** Stored readings the form has no field for. An edit sends them back unchanged, so it never erases them. */
export const EXTRA_STORAGE_FIELDS = [
  ["bootable", "Bootable"],
  ["partition_size", "Partition size"],
  ["waf", "WAF"],
] as const;
const NUMERIC_STORAGE_FIELDS: ReadonlySet<StorageField> = new Set(["power_on_hours", "power_cycles", "power_loss"]);

export type DriveRole = "os" | "recording";

/** One issue slot: general for most components; SSD / Storage has "ssd" and "partition". */
export type IssueSlotKey = string; // `${componentCode}/${slot}`
export type IssueEntry = {
  enabled: boolean;
  issue: string;
  other_component_text: string;
  ssd_error_detail: string;
  affected_partition: string;
  partition_condition: string;
  previous_issue_id: string;
};

export type ActionEntry = {
  enabled: boolean;
  firmware_before: string;
  firmware_after: string;
  conversion_from: string;
  conversion_to: string;
  conversion_details: string;
  other_text: string;
};

export type ReplacementEntry = {
  key: string; // component code, or "entire_mnvr"
  part_condition: "" | "new" | "used";
  new_part_model: string;
  new_serial: string;
  new_imei: string;
  new_sim_number: string;
};

export type VisitFormState = {
  imei: string;
  isJordan: "" | "yes" | "no";
  vehicle_number: string;
  visit_kind: "" | "on_site" | "rma";
  rma_removed_from_vehicle: string;
  imr_number: string;
  device_condition_id: string;
  customer_id: string;
  location_id: string;
  location_other: string;
  general_note: string;
  pending_actions: string;
  snapshot: Record<SnapshotField, string>;
  storage: Record<DriveRole, Record<StorageField, string>>;
  /** Values of EXTRA_STORAGE_FIELDS as they were loaded. */
  storageExtra?: Partial<Record<DriveRole, Record<string, string>>>;
  /** When the loaded visit was last changed; the database refuses a save from an older copy. */
  loadedUpdatedAt?: string;
  issues: Record<IssueSlotKey, IssueEntry>;
  actions: Record<string, ActionEntry>;
  repaired_components: string[];
  replacements: ReplacementEntry[];
  jordan: { report_url: string; report_note: string; escalation_outcome: string; reviewed_by: string };
};

function emptyRecord<K extends string>(keys: readonly (readonly [K, string])[]): Record<K, string> {
  return Object.fromEntries(keys.map(([k]) => [k, ""])) as Record<K, string>;
}

export function emptyIssue(): IssueEntry {
  return { enabled: false, issue: "", other_component_text: "", ssd_error_detail: "", affected_partition: "", partition_condition: "", previous_issue_id: "" };
}

export function emptyAction(): ActionEntry {
  return { enabled: false, firmware_before: "", firmware_after: "", conversion_from: "", conversion_to: "", conversion_details: "", other_text: "" };
}

export function emptyVisitForm(): VisitFormState {
  return {
    imei: "",
    isJordan: "",
    vehicle_number: "",
    visit_kind: "",
    rma_removed_from_vehicle: "",
    imr_number: "",
    device_condition_id: "",
    customer_id: "",
    location_id: "",
    location_other: "",
    general_note: "",
    pending_actions: "",
    snapshot: emptyRecord(SNAPSHOT_FIELDS),
    storage: { os: emptyRecord(STORAGE_FIELDS), recording: emptyRecord(STORAGE_FIELDS) },
    issues: {},
    actions: {},
    repaired_components: [],
    replacements: [],
    jordan: { report_url: "", report_note: "", escalation_outcome: "", reviewed_by: "" },
  };
}

/** Empty text means "not recorded" and is sent as null; nothing is invented. */
function txt(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

function stripNulls(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
}

export class VisitFormError extends Error {}

/**
 * Builds the create_visit / update_visit payload. Every section is sent in full,
 * so an edit replaces exactly what the form shows (and only on this visit).
 * Only the IMEI and the Jordan answer are required here (BR-117, BR-241); every
 * other field stays optional until FM-1..FM-26 are decided.
 */
export function buildVisitPayload(form: VisitFormState, mode: "create" | "update"): Record<string, unknown> {
  const imei = form.imei.trim();
  if (mode === "create" && imei === "") throw new VisitFormError("Device IMEI is required.");
  if (mode === "create" && form.isJordan === "") throw new VisitFormError("Answer “Jordan Team informed” (Yes or No).");

  const snapshot = stripNulls(Object.fromEntries(Object.entries(form.snapshot).map(([k, v]) => [k, txt(v)])));
  // The form only switches this choice off when the platform is no longer V3.
  if (snapshot.platform !== "V3") delete snapshot.v3_storage_config;

  const storage = (["os", "recording"] as DriveRole[])
    .map((role) => {
      const fields = form.storage[role];
      const values: Record<string, unknown> = stripNulls(
        Object.fromEntries(EXTRA_STORAGE_FIELDS.map(([k]) => [k, txt(form.storageExtra?.[role]?.[k])])),
      );
      for (const [k] of STORAGE_FIELDS) {
        const t = txt(fields[k]);
        if (t === null) continue;
        if (NUMERIC_STORAGE_FIELDS.has(k)) {
          const n = Number(t);
          if (!Number.isFinite(n) || n < 0) throw new VisitFormError(`${role === "os" ? "OS" : "Recording"} drive: ${k.replaceAll("_", " ")} must be a number of 0 or more.`);
          values[k] = n;
        } else {
          values[k] = t;
        }
      }
      return Object.keys(values).length === 0 ? null : { drive_role: role, ...values };
    })
    .filter((x): x is { drive_role: DriveRole } => x !== null);

  const issues = Object.entries(form.issues)
    .filter(([, e]) => e.enabled)
    .map(([key, e]) => {
      const [component, slot] = key.split("/");
      return stripNulls({
        component,
        issue_slot: slot || "general",
        issue: txt(e.issue),
        other_component_text: component === "other" ? txt(e.other_component_text) : null,
        ssd_error_detail: slot === "ssd" ? txt(e.ssd_error_detail) : null,
        affected_partition: slot === "partition" ? txt(e.affected_partition) : null,
        partition_condition: slot === "partition" ? txt(e.partition_condition) : null,
        previous_issue_id: txt(e.previous_issue_id),
      });
    });

  const actions = Object.entries(form.actions)
    .filter(([, a]) => a.enabled)
    .map(([code, a]) =>
      stripNulls({
        action: code,
        firmware_before: code === "pmm_firmware_updated" ? txt(a.firmware_before) : null,
        firmware_after: code === "pmm_firmware_updated" ? txt(a.firmware_after) : null,
        conversion_from: code === "platform_conversion" ? txt(a.conversion_from) : null,
        conversion_to: code === "platform_conversion" ? txt(a.conversion_to) : null,
        conversion_details: code === "platform_conversion" ? txt(a.conversion_details) : null,
        other_text: code === "other" ? txt(a.other_text) : null,
      }),
    );

  const replacements = form.replacements.map((r) => {
    const entire = r.key === "entire_mnvr";
    const noCondition = entire || r.key === "sim_modem" || r.key === "antenna"; // BR-119..BR-121
    return stripNulls({
      replacement_kind: entire ? "entire_mnvr" : "component",
      component: entire ? null : r.key,
      part_condition: noCondition ? null : txt(r.part_condition),
      new_part_model: txt(r.new_part_model),
      new_serial: txt(r.new_serial),
      new_imei: entire ? txt(r.new_imei) : null,
      new_sim_number: r.key === "sim_modem" ? txt(r.new_sim_number) : null,
    });
  });

  const payload: Record<string, unknown> = {
    vehicle_number: txt(form.vehicle_number),
    visit_kind: txt(form.visit_kind),
    rma_removed_from_vehicle: form.visit_kind === "rma" ? txt(form.rma_removed_from_vehicle) : null,
    imr_number: txt(form.imr_number),
    device_condition_id: txt(form.device_condition_id),
    customer_id: txt(form.customer_id),
    location_id: txt(form.location_id),
    location_other: txt(form.location_other),
    general_note: txt(form.general_note),
    pending_actions: txt(form.pending_actions),
    snapshot,
    storage,
    issues,
    actions,
    repaired_components: [...new Set(form.repaired_components)],
    replacements,
  };
  if (mode === "create") {
    payload.imei = imei;
    payload.is_jordan = form.isJordan === "yes";
  }
  if (mode === "update" && form.loadedUpdatedAt) payload.loaded_updated_at = form.loadedUpdatedAt;
  if (form.isJordan === "yes") {
    payload.jordan = stripNulls({
      report_url: txt(form.jordan.report_url),
      report_note: txt(form.jordan.report_note),
      escalation_outcome: txt(form.jordan.escalation_outcome),
      reviewed_by: txt(form.jordan.reviewed_by),
    });
  }
  return payload;
}

// ---------------------------------------------------------------------------
// Display-only permission hints (the server decides)
// ---------------------------------------------------------------------------

export type VisitAccessInput = {
  isAdmin: boolean;
  userId: string | null;
  visit: {
    technician_id: string;
    is_jordan: boolean;
    status: VisitStatus;
    edit_window_ends_at: string | null;
    monitoring_ends_at: string | null;
    deleted_at: string | null;
  };
  exceptions: { technician_id: string; expires_at: string; revoked_at: string | null }[];
  now?: Date;
};

export function visitEditAccess(input: VisitAccessInput): { canEdit: boolean; reason: string } {
  const { visit, isAdmin, userId } = input;
  const now = (input.now ?? new Date()).getTime();
  if (visit.deleted_at) return { canEdit: false, reason: "This visit is in the Recycle Bin." };
  if (isAdmin) return { canEdit: true, reason: "Admin" };
  if (!userId || visit.technician_id !== userId) return { canEdit: false, reason: "Only the visit's technician or an Admin can edit it." };
  if (!visit.is_jordan && visit.status === "resolved" && visit.edit_window_ends_at && now < Date.parse(visit.edit_window_ends_at)) {
    return { canEdit: true, reason: "Within the 24-hour editing window" };
  }
  if (visit.is_jordan && visit.status === "monitoring" && visit.monitoring_ends_at && now < Date.parse(visit.monitoring_ends_at)) return { canEdit: true, reason: "Jordan Report in Monitoring" };
  const active = input.exceptions.some((e) => e.technician_id === userId && !e.revoked_at && now < Date.parse(e.expires_at));
  if (active) return { canEdit: true, reason: "Admin exception (24 hours from the grant)" };
  return { canEdit: false, reason: "The editing period has ended. An Admin can grant a 24-hour exception." };
}

// ---------------------------------------------------------------------------
// Saved visit -> form (for editing)
// ---------------------------------------------------------------------------

type Coded = { code: string } | null;
export type SavedVisitParts = {
  visit: Record<string, unknown> & { is_jordan: boolean };
  device: { imei: string } | null;
  vehicle: { vehicle_number: string } | null;
  snapshot: Record<string, unknown> | null;
  storage: Record<string, unknown>[];
  issues: (Record<string, unknown> & { component: Coded })[];
  actions: (Record<string, unknown> & { action_type: Coded })[];
  repaired: { component: Coded }[];
  replacements: (Record<string, unknown> & { component: Coded })[];
  jordan: Record<string, unknown> | null;
};

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

export function formFromSavedVisit(d: SavedVisitParts): VisitFormState {
  const f = emptyVisitForm();
  f.loadedUpdatedAt = s(d.visit.updated_at) || undefined;
  f.imei = s(d.device?.imei);
  f.isJordan = d.visit.is_jordan ? "yes" : "no";
  f.vehicle_number = s(d.vehicle?.vehicle_number);
  f.visit_kind = (s(d.visit.visit_kind) as VisitFormState["visit_kind"]) || "";
  for (const k of ["rma_removed_from_vehicle", "imr_number", "device_condition_id", "customer_id", "location_id",
                   "location_other", "general_note", "pending_actions"] as const) {
    f[k] = s(d.visit[k]);
  }
  for (const [k] of SNAPSHOT_FIELDS) f.snapshot[k] = s(d.snapshot?.[k]);
  for (const r of d.storage) {
    const role = r.drive_role as DriveRole;
    if (role !== "os" && role !== "recording") continue;
    for (const [k] of STORAGE_FIELDS) f.storage[role][k] = s(r[k]);
    (f.storageExtra ??= {})[role] = Object.fromEntries(EXTRA_STORAGE_FIELDS.map(([k]) => [k, s(r[k])]));
  }
  for (const i of d.issues) {
    if (!i.component) continue;
    f.issues[`${i.component.code}/${s(i.issue_slot) || "general"}`] = {
      enabled: true,
      issue: s(i.issue),
      other_component_text: s(i.other_component_text),
      ssd_error_detail: s(i.ssd_error_detail),
      affected_partition: s(i.affected_partition),
      partition_condition: s(i.partition_condition),
      previous_issue_id: s(i.previous_issue_id),
    };
  }
  for (const a of d.actions) {
    if (!a.action_type) continue;
    f.actions[a.action_type.code] = {
      enabled: true,
      firmware_before: s(a.firmware_before),
      firmware_after: s(a.firmware_after),
      conversion_from: s(a.conversion_from),
      conversion_to: s(a.conversion_to),
      conversion_details: s(a.conversion_details),
      other_text: s(a.other_text),
    };
  }
  f.repaired_components = d.repaired.map((r) => r.component?.code).filter((c): c is string => !!c);
  f.replacements = d.replacements.map((r) => ({
    key: r.replacement_kind === "entire_mnvr" ? "entire_mnvr" : s(r.component?.code),
    part_condition: (s(r.part_condition) as ReplacementEntry["part_condition"]) || "",
    new_part_model: s(r.new_part_model),
    new_serial: s(r.new_serial),
    new_imei: s(r.new_imei),
    new_sim_number: s(r.new_sim_number),
  }));
  if (d.jordan) {
    f.jordan = {
      report_url: s(d.jordan.report_url),
      report_note: s(d.jordan.report_note),
      escalation_outcome: s(d.jordan.escalation_outcome),
      reviewed_by: s(d.jordan.reviewed_by),
    };
  }
  return f;
}
