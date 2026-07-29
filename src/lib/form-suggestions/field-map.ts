/**
 * Whitelist of autocomplete field names for filter/form suggestions.
 * Values are loaded via get_field_suggestion_values RPC (issue-scoped).
 */
export type FormSuggestionFieldName =
  | "software_version"
  | "flespi_status"
  | "screen_status"
  | "dotmatrix_status"
  | "motherboard_type"
  | "pmm_type"
  | "ssd_type"
  | "issue_type"
  | "motherboard_issue"
  | "pmm_issue"
  | "ssd_issue"
  | "other_issue"
  | "vehicle_number"
  | "imei"
  | "device_tickets";

export const ALL_FORM_SUGGESTION_FIELDS = [
  "software_version",
  "flespi_status",
  "screen_status",
  "dotmatrix_status",
  "motherboard_type",
  "pmm_type",
  "ssd_type",
  "issue_type",
  "motherboard_issue",
  "pmm_issue",
  "ssd_issue",
  "other_issue",
  "vehicle_number",
  "imei",
  "device_tickets",
] as const satisfies readonly FormSuggestionFieldName[];

const SUGGESTION_FIELD_SET = new Set<string>(ALL_FORM_SUGGESTION_FIELDS);

/** Documentation of logical column sources (RPC joins through issues). */
export const FORM_SUGGESTION_FIELD_SOURCES: Record<
  FormSuggestionFieldName,
  { table: string; column: string }
> = {
  software_version: { table: "device_status", column: "software_version" },
  flespi_status: { table: "device_status", column: "flespi_status" },
  screen_status: { table: "device_status", column: "screen_status" },
  dotmatrix_status: { table: "device_status", column: "dotmatrix_status" },
  motherboard_type: { table: "hardware", column: "motherboard_type" },
  pmm_type: { table: "hardware", column: "pmm_type" },
  ssd_type: { table: "storage", column: "ssd_type" },
  issue_type: { table: "issues", column: "issue_type" },
  motherboard_issue: { table: "issues", column: "motherboard_issue" },
  pmm_issue: { table: "issues", column: "pmm_issue" },
  ssd_issue: { table: "issues", column: "ssd_issue" },
  other_issue: { table: "issues", column: "other_issue" },
  vehicle_number: { table: "vehicles", column: "vehicle_number" },
  imei: { table: "device", column: "imei" },
  device_tickets: { table: "device", column: "tickets" },
};

export function isFormSuggestionFieldName(value: string): value is FormSuggestionFieldName {
  return SUGGESTION_FIELD_SET.has(value);
}
