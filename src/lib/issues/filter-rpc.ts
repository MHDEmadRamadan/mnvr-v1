import type { IssueQueryFilters, IssueSort, TextFilterValue } from "@/types/issue";

/** JSON payload accepted by `page_filtered_issues` / `count_filtered_issues`. */
export type IssueFilterRpcPayload = Record<string, string | boolean | number | string[]>;

/** Keys accepted by `page_filtered_issues` / `get_field_suggestion_values`. */
export const ISSUE_FILTER_RPC_KEYS = new Set([
  "globalSearch",
  "issueType",
  "motherboardIssue",
  "pmmIssue",
  "ssdIssue",
  "otherIssue",
  "deviceImei",
  "deviceTickets",
  "vehicleNumber",
  "softwareVersion",
  "pmmSoftware",
  "flespiStatus",
  "screenStatus",
  "dotmatrixStatus",
  "motherboardType",
  "pmmType",
  "ssdType",
  "ssd",
  "motherboard",
  "sataCable",
  "imeiChanged",
  "simChanged",
  "createdBy",
  "editedBy",
  "createdFrom",
  "createdTo",
  "sshStatus",
  "diskHealth",
  "deviceChanged",
  "pmmReplaced",
  "jordanReported",
  "visitStatus",
  "jordanReviewedBy",
  "powerOnHoursMin",
  "powerOnHoursMax",
  "powerCyclesMin",
  "powerCyclesMax",
  "powerOffCountMin",
  "powerOffCountMax",
  "lifetimeMin",
  "lifetimeMax",
  "criticalOnly",
  "recycleBinOnly",
]);

/** Strip unknown keys from untrusted filter JSON before RPC calls. */
export function sanitizeIssueFilterRpcPayload(raw: unknown): IssueFilterRpcPayload {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: IssueFilterRpcPayload = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ISSUE_FILTER_RPC_KEYS.has(key)) continue;
    if (typeof value === "boolean" || typeof value === "number") {
      out[key] = value;
    } else if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) out[key] = trimmed;
    } else if (Array.isArray(value)) {
      const items = value
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim())
        .filter(Boolean);
      if (items.length === 1) out[key] = items[0];
      else if (items.length > 1) out[key] = [...new Set(items)];
    }
  }
  return out;
}

const SORT_KEY_TO_SQL: Record<string, string> = {
  createdAt: "created_at",
  editedAt: "edited_at",
  issueType: "issue_type",
  motherboardIssue: "motherboard_issue",
  pmmIssue: "pmm_issue",
  ssdIssue: "ssd_issue",
  otherIssue: "other_issue",
  description: "description",
  deviceImei: "imei",
  deviceTickets: "tickets",
  vehicleNumber: "vehicle_number",
  flespiStatus: "flespi_status",
  screenStatus: "screen_status",
  repeatCount: "repeat_count",
  deletedAt: "deleted_at",
};

export function resolveFilterSort(sort: IssueSort): { sortKey: string; ascending: boolean } {
  return {
    sortKey: SORT_KEY_TO_SQL[sort.key] ?? "created_at",
    ascending: sort.direction === "asc",
  };
}

export function normalizeTextFilterValues(value: TextFilterValue | undefined): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return [...new Set(value.map((v) => v.trim()).filter(Boolean))];
  }
  const trimmed = value.trim();
  return trimmed ? [trimmed] : [];
}

function setTextOrMulti(
  out: IssueFilterRpcPayload,
  key: string,
  value: TextFilterValue | undefined,
) {
  const values = normalizeTextFilterValues(value);
  if (values.length === 0) return;
  out[key] = values.length === 1 ? values[0] : values;
}

/** Serialize IssueQueryFilters for the Postgres RPC (omit empty values). */
export function issueQueryFiltersToRpcPayload(
  filters: IssueQueryFilters,
  extras?: { criticalOnly?: boolean; recycleBinOnly?: boolean },
): IssueFilterRpcPayload {
  const out: IssueFilterRpcPayload = {};

  const setText = (key: string, value: string | undefined) => {
    if (value?.trim()) out[key] = value.trim();
  };
  const setBool = (key: string, value: boolean | undefined) => {
    if (value === true || value === false) out[key] = value;
  };
  const setNum = (key: string, value: number | undefined) => {
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  };

  setText("globalSearch", filters.globalSearch);
  setTextOrMulti(out, "issueType", filters.issueType);
  setTextOrMulti(out, "motherboardIssue", filters.motherboardIssue);
  setTextOrMulti(out, "pmmIssue", filters.pmmIssue);
  setTextOrMulti(out, "ssdIssue", filters.ssdIssue);
  setTextOrMulti(out, "otherIssue", filters.otherIssue);
  setTextOrMulti(out, "deviceImei", filters.deviceImei);
  setTextOrMulti(out, "deviceTickets", filters.deviceTickets);
  setTextOrMulti(out, "vehicleNumber", filters.vehicleNumber);
  setTextOrMulti(out, "softwareVersion", filters.softwareVersion);
  setTextOrMulti(out, "pmmSoftware", filters.pmmSoftware);
  setTextOrMulti(out, "flespiStatus", filters.flespiStatus);
  setTextOrMulti(out, "screenStatus", filters.screenStatus);
  setTextOrMulti(out, "dotmatrixStatus", filters.dotmatrixStatus);
  setTextOrMulti(out, "motherboardType", filters.motherboardType);
  setTextOrMulti(out, "pmmType", filters.pmmType);
  setTextOrMulti(out, "ssdType", filters.ssdType);
  setText("ssd", filters.ssd);
  setText("motherboard", filters.motherboard);
  setText("sataCable", filters.sataCable);
  setText("imeiChanged", filters.imeiChanged);
  setText("simChanged", filters.simChanged);
  setText("visitStatus", filters.visitStatus);
  setText("createdBy", filters.createdBy);
  setText("editedBy", filters.editedBy);
  setText("createdFrom", filters.createdFrom);
  setText("createdTo", filters.createdTo);

  for (const key of ["sshStatus", "diskHealth"] as const) {
    const value = filters[key];
    if (value === "notRecorded") out[key] = value;
    else setBool(key, value);
  }
  setBool("deviceChanged", filters.deviceChanged);
  setBool("pmmReplaced", filters.pmmReplaced);
  setBool("jordanReported", filters.jordanReported);
  setTextOrMulti(out, "jordanReviewedBy", filters.jordanReviewedBy);

  setNum("powerOnHoursMin", filters.powerOnHoursMin);
  setNum("powerOnHoursMax", filters.powerOnHoursMax);
  setNum("powerCyclesMin", filters.powerCyclesMin);
  setNum("powerCyclesMax", filters.powerCyclesMax);
  setNum("powerOffCountMin", filters.powerOffCountMin);
  setNum("powerOffCountMax", filters.powerOffCountMax);
  setNum("lifetimeMin", filters.lifetimeMin);
  setNum("lifetimeMax", filters.lifetimeMax);

  if (extras?.criticalOnly) out.criticalOnly = true;
  if (extras?.recycleBinOnly) out.recycleBinOnly = true;

  return out;
}
