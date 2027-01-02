import type { MaintenanceRecordFormValues } from "@/types/maintenance-record";
import {
  REPLACEMENT_MOTHERBOARD_OPTIONS,
  REPLACEMENT_SATA_CABLE_OPTIONS,
  REPLACEMENT_SSD_OPTIONS,
} from "@/types/replacements";
import type { FormSuggestionFieldName } from "@/lib/form-suggestions/field-map";

export type MaintenanceFormSectionId =
  | "vehicle"
  | "device"
  | "deviceStatus"
  | "hardware"
  | "storage"
  | "replacements"
  | "issue"
  | "jordan";

export type MaintenanceFormFieldType =
  | "text"
  | "textarea"
  | "combobox"
  | "boolean"
  | "recorded-boolean"
  | "replacement-change"
  | "enum"
  | "int"
  | "float"
  | "summary-ssd";

export type MaintenanceFormFieldConfig = {
  key: keyof MaintenanceRecordFormValues;
  label: string;
  type: MaintenanceFormFieldType;
  section: MaintenanceFormSectionId;
  required?: boolean;
  /** DB column name for autocomplete suggestions (distinct values query). */
  suggestionField?: FormSuggestionFieldName;
  /** Minimum typed characters before showing suggestion dropdown (default 0). */
  suggestionMinChars?: number;
  /** Maximum suggestions shown in the dropdown (default unlimited). */
  maxSuggestions?: number;
  enumOptions?: readonly string[];
  /** Labels for a Yes / No reading that may also be "Not recorded". */
  booleanLabels?: { yes: string; no: string };
  allowCustom?: boolean;
  placeholder?: string;
  className?: string;
  autoComplete?: string;
  /** Omit from Add/Edit form UI; value still submitted from form state. */
  hidden?: boolean;
  /** Render without a field label (section description provides context). */
  hideLabel?: boolean;
  /** Hide this field unless the referenced boolean form key is true. */
  visibleWhen?: keyof MaintenanceRecordFormValues;
  /** Static helper text shown under the field (entity hints take precedence). */
  helperText?: string;
};

export const MAINTENANCE_FORM_SECTIONS: {
  id: MaintenanceFormSectionId;
  title: string;
  description?: string;
  gridClassName: string;
}[] = [
  { id: "vehicle", title: "Vehicle", gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2" },
  { id: "device", title: "Device", gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2" },
  { id: "deviceStatus", title: "Device status", gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2" },
  {
    id: "issue",
    title: "Issue",
    gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2",
  },
  { id: "hardware", title: "Hardware", gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2" },
  { id: "storage", title: "Storage", gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2" },
  {
    id: "replacements",
    title: "Replacements",
    gridClassName: "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3",
  },
  {
    id: "jordan",
    title: "Jordan Team",
    gridClassName: "grid grid-cols-1 gap-4 md:grid-cols-2",
  },
];

export const MAINTENANCE_FORM_FIELDS: MaintenanceFormFieldConfig[] = [
  {
    key: "vehicleNumber",
    label: "Vehicle number",
    type: "combobox",
    section: "vehicle",
    required: true,
    suggestionField: "vehicle_number",
    allowCustom: true,
    suggestionMinChars: 1,
    maxSuggestions: 15,
  },
  {
    key: "vehicleDescription",
    label: "Vehicle description",
    type: "textarea",
    section: "vehicle",
    className: "md:col-span-2",
    hidden: true,
  },
  {
    key: "imei",
    label: "IMEI",
    type: "combobox",
    section: "device",
    required: true,
    suggestionField: "imei",
    allowCustom: true,
    autoComplete: "off",
    suggestionMinChars: 1,
    maxSuggestions: 15,
  },
  {
    key: "deviceDescription",
    label: "Device description",
    type: "textarea",
    section: "device",
    className: "md:col-span-2",
    hidden: true,
  },
  {
    key: "deviceTickets",
    label: "Tickets (Jira)",
    type: "text",
    section: "device",
    className: "md:col-span-2",
    placeholder: "e.g. 25465 or IHD-25465",
  },
  {
    key: "softwareVersion",
    label: "Software version",
    type: "combobox",
    section: "deviceStatus",
    suggestionField: "software_version",
    allowCustom: true,
  },
  {
    key: "flespiStatus",
    label: "Flespi status",
    type: "combobox",
    section: "deviceStatus",
    suggestionField: "flespi_status",
    allowCustom: true,
  },
  {
    key: "screenStatus",
    label: "Screen status",
    type: "combobox",
    section: "deviceStatus",
    suggestionField: "screen_status",
    allowCustom: true,
  },
  {
    key: "dotmatrixStatus",
    label: "Dotmatrix status",
    type: "combobox",
    section: "deviceStatus",
    suggestionField: "dotmatrix_status",
    allowCustom: true,
  },
  { key: "pmmSoftware", label: "PMM software version", type: "text", section: "deviceStatus", placeholder: "e.g. 2.05" },
  {
    key: "sshStatus",
    label: "SSH status",
    type: "recorded-boolean",
    section: "deviceStatus",
    booleanLabels: { yes: "Yes", no: "No" },
  },
  {
    key: "deviceStatusDescription",
    label: "Description",
    type: "textarea",
    section: "deviceStatus",
    className: "md:col-span-2",
    hidden: true,
  },
  {
    key: "motherboardType",
    label: "Motherboard type",
    type: "combobox",
    section: "hardware",
    suggestionField: "motherboard_type",
    allowCustom: true,
  },
  {
    key: "pmmType",
    label: "PMM type",
    type: "combobox",
    section: "hardware",
    suggestionField: "pmm_type",
    allowCustom: true,
  },
  {
    key: "hardwareDescription",
    label: "Hardware description",
    type: "textarea",
    section: "hardware",
    className: "md:col-span-2",
    hidden: true,
  },
  {
    key: "ssdType",
    label: "SSD type",
    type: "combobox",
    section: "storage",
    suggestionField: "ssd_type",
    allowCustom: true,
  },
  {
    key: "diskHealth",
    label: "Disk health",
    type: "recorded-boolean",
    section: "storage",
    booleanLabels: { yes: "Healthy", no: "Unhealthy" },
  },
  { key: "powerOnHours", label: "Power on hours", type: "int", section: "storage" },
  { key: "powerCycles", label: "Power cycles", type: "int", section: "storage" },
  { key: "powerOff", label: "Power off", type: "int", section: "storage" },
  { key: "lifetime", label: "Lifetime", type: "int", section: "storage" },
  {
    key: "summarySsd",
    label: "SSD Summary",
    type: "summary-ssd",
    section: "storage",
    className: "md:col-span-2",
  },
  {
    key: "storageDescription",
    label: "Storage description",
    type: "textarea",
    section: "storage",
    className: "md:col-span-2",
    hidden: true,
  },
  {
    key: "ssd",
    label: "SSD replacement",
    type: "enum",
    section: "replacements",
    enumOptions: REPLACEMENT_SSD_OPTIONS,
  },
  {
    key: "motherboard",
    label: "Motherboard replacement",
    type: "enum",
    section: "replacements",
    enumOptions: REPLACEMENT_MOTHERBOARD_OPTIONS,
  },
  {
    key: "sataCable",
    label: "SATA cable",
    type: "enum",
    section: "replacements",
    enumOptions: REPLACEMENT_SATA_CABLE_OPTIONS,
  },
  {
    key: "imeiChanged",
    label: "IMEI changed",
    type: "replacement-change",
    section: "replacements",
    placeholder: "New IMEI",
  },
  {
    key: "simChanged",
    label: "SIM changed",
    type: "replacement-change",
    section: "replacements",
    placeholder: "New SIM",
  },
  { key: "deviceChanged", label: "Device changed", type: "boolean", section: "replacements" },
  { key: "pmmReplaced", label: "PMM replaced", type: "boolean", section: "replacements" },
  {
    key: "replacementsDescription",
    label: "Replacements description",
    type: "textarea",
    section: "replacements",
    className: "sm:col-span-2 lg:col-span-3",
    hidden: true,
  },
  {
    key: "issueType",
    label: "Issue type",
    type: "combobox",
    section: "issue",
    suggestionField: "issue_type",
    allowCustom: true,
    required: true,
  },
  {
    key: "motherboardIssue",
    label: "Motherboard issue",
    type: "combobox",
    section: "issue",
    suggestionField: "motherboard_issue",
    allowCustom: true,
  },
  {
    key: "pmmIssue",
    label: "PMM issue",
    type: "combobox",
    section: "issue",
    suggestionField: "pmm_issue",
    allowCustom: true,
  },
  {
    key: "ssdIssue",
    label: "SSD issue",
    type: "combobox",
    section: "issue",
    suggestionField: "ssd_issue",
    allowCustom: true,
  },
  {
    key: "otherIssue",
    label: "Other issue",
    type: "combobox",
    section: "issue",
    suggestionField: "other_issue",
    allowCustom: true,
  },
  {
    key: "issueDescription",
    label: "Description",
    type: "textarea",
    section: "issue",
    className: "md:col-span-2",
  },
  {
    key: "jordanReported",
    label: "Reported to Jordan",
    type: "boolean",
    section: "jordan",
    className: "md:col-span-2",
    helperText: "Choose this before the first save; it cannot change later. The visit then stays in Monitoring for up to 30 days.",
  },
  {
    key: "jordanReviewedBy",
    label: "Reviewed by",
    type: "text",
    section: "jordan",
    placeholder: "e.g. T.J",
    visibleWhen: "jordanReported",
  },
  {
    key: "jordanReportNote",
    label: "Jordan report note",
    type: "textarea",
    section: "jordan",
    className: "md:col-span-2",
    placeholder: "Optional note for the Jordan team…",
    visibleWhen: "jordanReported",
  },
  {
    key: "jordanReportUrl",
    label: "Jordan Report Link",
    type: "text",
    section: "jordan",
    className: "md:col-span-2",
    placeholder: "https://teams.microsoft.com/l/message/…",
    helperText: "Link to the report/message sent to the Jordan Team via Microsoft Teams.",
    visibleWhen: "jordanReported",
  },
];

export function fieldsForSection(section: MaintenanceFormSectionId): MaintenanceFormFieldConfig[] {
  return MAINTENANCE_FORM_FIELDS.filter((f) => f.section === section && !f.hidden);
}

export const COMBOBOX_FORM_FIELDS = MAINTENANCE_FORM_FIELDS.filter((f) => f.type === "combobox");

/** Visible field keys in display order — used for focus-on-error. */
export const MAINTENANCE_FORM_FIELD_ORDER = MAINTENANCE_FORM_FIELDS.filter((f) => !f.hidden).map(
  (f) => f.key,
);

/** Map form field key → accordion section id. */
export const MAINTENANCE_FIELD_SECTION_MAP: Record<string, MaintenanceFormSectionId> =
  Object.fromEntries(MAINTENANCE_FORM_FIELDS.map((f) => [f.key, f.section]));
