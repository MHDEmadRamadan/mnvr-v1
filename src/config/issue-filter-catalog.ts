/**
 * Issues filter catalog — schema columns only, primary bar + Advanced sections.
 */

import type { FormSuggestionFieldName } from "@/lib/form-suggestions/field-map";
import { VISIT_STATUS_LABELS, VISIT_STATUSES } from "@/lib/issues/lifecycle";
import {
  REPLACEMENT_MOTHERBOARD_OPTIONS,
  REPLACEMENT_SATA_CABLE_OPTIONS,
  REPLACEMENT_SSD_OPTIONS,
} from "@/types/replacements";

export type IssueFilterCategory =
  | "primary"
  | "vehicle"
  | "device"
  | "deviceStatus"
  | "hardware"
  | "storage"
  | "replacements"
  | "issueInfo";

export type IssueFilterControlType =
  | "text"
  | "multiAutocomplete"
  | "enum"
  | "boolean"
  | "date"
  | "numericRange"
  | "triStateText";

export type IssueFilterFieldId =
  | "globalSearch"
  | "date"
  | "vehicleNumber"
  | "deviceImei"
  | "issueType"
  | "deviceTickets"
  | "softwareVersion"
  | "pmmSoftware"
  | "flespiStatus"
  | "screenStatus"
  | "dotmatrixStatus"
  | "sshStatus"
  | "motherboardType"
  | "pmmType"
  | "ssdType"
  | "diskHealth"
  | "lifetime"
  | "powerOnHours"
  | "powerCycles"
  | "powerOffCount"
  | "ssd"
  | "motherboard"
  | "sataCable"
  | "deviceChanged"
  | "pmmReplaced"
  | "imeiChanged"
  | "simChanged"
  | "motherboardIssue"
  | "pmmIssue"
  | "ssdIssue"
  | "otherIssue"
  | "visitStatus"
  | "jordanReported"
  | "jordanReviewedBy"
  | "createdBy"
  | "editedBy";

export type IssueFilterFieldDef = {
  id: IssueFilterFieldId;
  label: string;
  category: IssueFilterCategory;
  control: IssueFilterControlType;
  primary?: boolean;
  advanced?: boolean;
  suggestionField?: FormSuggestionFieldName;
  enumOptions?: readonly string[];
  enumLabels?: Readonly<Record<string, string>>;
  /** Boolean readings that can also be missing. */
  allowNotRecorded?: boolean;
  stateKeys: readonly string[];
};

/** State keys that hold string[] (multi-select OR within field; different fields combine with AND). */
export const MULTI_VALUE_FILTER_KEYS = [
  "vehicleNumber",
  "deviceImei",
  "issueType",
  "deviceTickets",
  "softwareVersion",
  "pmmSoftware",
  "motherboardType",
  "pmmType",
  "ssdType",
  "motherboardIssue",
  "pmmIssue",
  "ssdIssue",
  "otherIssue",
  "jordanReviewedBy",
  "flespiStatus",
  "screenStatus",
  "dotmatrixStatus",
] as const;

/** Legacy URL/state keys stripped when merging filter params (no longer filterable). */
export const DEPRECATED_FILTER_PARAM_KEYS = [
  "description",
  "vehicleDescription",
  "deviceDescription",
  "hardwareDescription",
  "storageDescription",
  "replacementsDescription",
  "deviceStatusDescription",
  "summarySsd",
] as const;

export const ISSUE_FILTER_CATEGORY_LABELS: Record<IssueFilterCategory, string> = {
  primary: "Primary",
  vehicle: "Vehicle",
  device: "Device",
  deviceStatus: "Device Status",
  hardware: "Hardware",
  storage: "Storage",
  replacements: "Replacements",
  issueInfo: "Issue Information",
};

export const ISSUE_FILTER_CATEGORY_ORDER: IssueFilterCategory[] = [
  "vehicle",
  "device",
  "deviceStatus",
  "hardware",
  "storage",
  "replacements",
  "issueInfo",
];

export const ISSUE_FILTER_FIELDS: readonly IssueFilterFieldDef[] = [
  {
    id: "globalSearch",
    label: "Search",
    category: "primary",
    control: "text",
    primary: true,
    stateKeys: ["globalSearch"],
  },
  {
    id: "date",
    label: "Date",
    category: "primary",
    control: "date",
    primary: true,
    stateKeys: ["dateMode", "fromDate", "toDate"],
  },
  {
    id: "vehicleNumber",
    label: "Vehicle Number",
    category: "primary",
    control: "multiAutocomplete",
    primary: true,
    suggestionField: "vehicle_number",
    stateKeys: ["vehicleNumber"],
  },
  {
    id: "deviceImei",
    label: "IMEI",
    category: "primary",
    control: "multiAutocomplete",
    primary: true,
    suggestionField: "imei",
    stateKeys: ["deviceImei"],
  },
  {
    id: "issueType",
    label: "Issue Type",
    category: "primary",
    control: "multiAutocomplete",
    primary: true,
    suggestionField: "issue_type",
    stateKeys: ["issueType"],
  },

  // Device
  {
    id: "deviceTickets",
    label: "Tickets",
    category: "device",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "device_tickets",
    stateKeys: ["deviceTickets"],
  },

  // Device Status
  {
    id: "softwareVersion",
    label: "Software Version",
    category: "deviceStatus",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "software_version",
    stateKeys: ["softwareVersion"],
  },
  {
    id: "pmmSoftware",
    label: "PMM Software",
    category: "deviceStatus",
    control: "multiAutocomplete",
    advanced: true,
    stateKeys: ["pmmSoftware"],
  },
  {
    id: "flespiStatus",
    label: "Flespi Status",
    category: "deviceStatus",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "flespi_status",
    stateKeys: ["flespiStatus"],
  },
  {
    id: "screenStatus",
    label: "Screen Status",
    category: "deviceStatus",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "screen_status",
    stateKeys: ["screenStatus"],
  },
  {
    id: "dotmatrixStatus",
    label: "Dot Matrix Status",
    category: "deviceStatus",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "dotmatrix_status",
    stateKeys: ["dotmatrixStatus"],
  },
  {
    id: "sshStatus",
    label: "SSH Status",
    category: "deviceStatus",
    control: "boolean",
    advanced: true,
    allowNotRecorded: true,
    stateKeys: ["sshStatus"],
  },

  // Hardware
  {
    id: "motherboardType",
    label: "Motherboard Type",
    category: "hardware",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "motherboard_type",
    stateKeys: ["motherboardType"],
  },
  {
    id: "pmmType",
    label: "PMM Type",
    category: "hardware",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "pmm_type",
    stateKeys: ["pmmType"],
  },

  // Storage
  {
    id: "ssdType",
    label: "SSD Type",
    category: "storage",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "ssd_type",
    stateKeys: ["ssdType"],
  },
  {
    id: "diskHealth",
    label: "Disk Health",
    category: "storage",
    control: "boolean",
    advanced: true,
    allowNotRecorded: true,
    stateKeys: ["diskHealth"],
  },
  {
    id: "lifetime",
    label: "Lifetime",
    category: "storage",
    control: "numericRange",
    advanced: true,
    stateKeys: ["lifetimeMin", "lifetimeMax"],
  },
  {
    id: "powerOnHours",
    label: "Power On Hours",
    category: "storage",
    control: "numericRange",
    advanced: true,
    stateKeys: ["powerOnHoursMin", "powerOnHoursMax"],
  },
  {
    id: "powerCycles",
    label: "Power Cycles",
    category: "storage",
    control: "numericRange",
    advanced: true,
    stateKeys: ["powerCyclesMin", "powerCyclesMax"],
  },
  {
    id: "powerOffCount",
    label: "Power Off Count",
    category: "storage",
    control: "numericRange",
    advanced: true,
    stateKeys: ["powerOffCountMin", "powerOffCountMax"],
  },

  // Replacements
  {
    id: "ssd",
    label: "SSD",
    category: "replacements",
    control: "enum",
    advanced: true,
    enumOptions: REPLACEMENT_SSD_OPTIONS,
    stateKeys: ["ssd"],
  },
  {
    id: "motherboard",
    label: "Motherboard",
    category: "replacements",
    control: "enum",
    advanced: true,
    enumOptions: REPLACEMENT_MOTHERBOARD_OPTIONS,
    stateKeys: ["motherboard"],
  },
  {
    id: "sataCable",
    label: "SATA Cable",
    category: "replacements",
    control: "enum",
    advanced: true,
    enumOptions: REPLACEMENT_SATA_CABLE_OPTIONS,
    stateKeys: ["sataCable"],
  },
  {
    id: "deviceChanged",
    label: "Device Changed",
    category: "replacements",
    control: "boolean",
    advanced: true,
    stateKeys: ["deviceChanged"],
  },
  {
    id: "pmmReplaced",
    label: "PMM Replaced",
    category: "replacements",
    control: "boolean",
    advanced: true,
    stateKeys: ["pmmReplaced"],
  },
  {
    id: "imeiChanged",
    label: "IMEI Changed",
    category: "replacements",
    control: "triStateText",
    advanced: true,
    stateKeys: ["imeiChanged"],
  },
  {
    id: "simChanged",
    label: "SIM Changed",
    category: "replacements",
    control: "triStateText",
    advanced: true,
    stateKeys: ["simChanged"],
  },

  // Issue Information
  {
    id: "motherboardIssue",
    label: "Motherboard Issue",
    category: "issueInfo",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "motherboard_issue",
    stateKeys: ["motherboardIssue"],
  },
  {
    id: "pmmIssue",
    label: "PMM Issue",
    category: "issueInfo",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "pmm_issue",
    stateKeys: ["pmmIssue"],
  },
  {
    id: "ssdIssue",
    label: "SSD Issue",
    category: "issueInfo",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "ssd_issue",
    stateKeys: ["ssdIssue"],
  },
  {
    id: "otherIssue",
    label: "Other Issue",
    category: "issueInfo",
    control: "multiAutocomplete",
    advanced: true,
    suggestionField: "other_issue",
    stateKeys: ["otherIssue"],
  },
  {
    id: "visitStatus",
    label: "Visit status",
    category: "issueInfo",
    control: "enum",
    advanced: true,
    enumOptions: [...VISIT_STATUSES, "notRecorded"],
    enumLabels: VISIT_STATUS_LABELS,
    stateKeys: ["visitStatus"],
  },
  {
    id: "jordanReported",
    label: "Reported to Jordan",
    category: "issueInfo",
    control: "boolean",
    advanced: true,
    stateKeys: ["jordanReported"],
  },
  {
    id: "jordanReviewedBy",
    label: "Jordan Reviewed By",
    category: "issueInfo",
    control: "multiAutocomplete",
    advanced: true,
    stateKeys: ["jordanReviewedBy"],
  },
  {
    id: "createdBy",
    label: "Created By",
    category: "issueInfo",
    control: "text",
    advanced: true,
    stateKeys: ["createdBy"],
  },
  {
    id: "editedBy",
    label: "Edited By",
    category: "issueInfo",
    control: "text",
    advanced: true,
    stateKeys: ["editedBy"],
  },
] as const;

const FIELD_BY_ID = new Map(ISSUE_FILTER_FIELDS.map((f) => [f.id, f]));

export function getIssueFilterField(id: IssueFilterFieldId): IssueFilterFieldDef | undefined {
  return FIELD_BY_ID.get(id);
}

export const PRIMARY_ISSUE_FILTER_IDS = ISSUE_FILTER_FIELDS.filter((f) => f.primary).map((f) => f.id);

/** Multi-select controls render inline chips — exclude from the toolbar chip row. */
export const INLINE_MULTI_CHIP_FILTER_IDS = ISSUE_FILTER_FIELDS.filter(
  (f) => f.control === "multiAutocomplete",
).map((f) => f.id);

export const ADVANCED_ISSUE_FILTER_FIELDS = ISSUE_FILTER_FIELDS.filter((f) => f.advanced);
