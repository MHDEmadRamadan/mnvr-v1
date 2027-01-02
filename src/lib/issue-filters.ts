import { VISIT_STATUS_LABELS, visitStatusLabel, type VisitStatus } from "@/lib/issues/lifecycle";
import type { IssueQueryFilters, TextFilterValue } from "@/types/issue";
import type { IssueFilterFieldId } from "@/config/issue-filter-catalog";
import {
  DEPRECATED_FILTER_PARAM_KEYS,
  getIssueFilterField,
  INLINE_MULTI_CHIP_FILTER_IDS,
  ISSUE_FILTER_FIELDS,
  MULTI_VALUE_FILTER_KEYS,
} from "@/config/issue-filter-catalog";
import type {
  ReplacementMotherboard,
  ReplacementSataCable,
  ReplacementSsd,
} from "@/types/replacements";
import { normalizeTextFilterValues } from "@/lib/issues/filter-rpc";

export type IssuesFilterState = {
  globalSearch: string;
  dateMode: "all" | "current_month" | "range";
  fromDate: string;
  toDate: string;
  vehicleNumber: string[];
  deviceImei: string[];
  issueType: string[];
  deviceTickets: string[];
  softwareVersion: string[];
  pmmSoftware: string[];
  motherboardType: string[];
  pmmType: string[];
  ssdType: string[];
  motherboardIssue: string[];
  pmmIssue: string[];
  ssdIssue: string[];
  otherIssue: string[];
  deviceChanged: "" | "true" | "false";
  pmmReplaced: "" | "true" | "false";
  ssd: "" | ReplacementSsd;
  motherboard: "" | ReplacementMotherboard;
  sataCable: "" | ReplacementSataCable;
  imeiChanged: string;
  simChanged: string;
  jordanReported: "" | "true" | "false";
  visitStatus: "" | VisitStatus | "notRecorded";
  jordanReviewedBy: string[];
  createdBy: string;
  editedBy: string;
  flespiStatus: string[];
  screenStatus: string[];
  dotmatrixStatus: string[];
  sshStatus: "" | "true" | "false" | "notRecorded";
  diskHealth: "" | "true" | "false" | "notRecorded";
  powerOnHoursMin: string;
  powerOnHoursMax: string;
  powerCyclesMin: string;
  powerCyclesMax: string;
  powerOffCountMin: string;
  powerOffCountMax: string;
  lifetimeMin: string;
  lifetimeMax: string;
};

export type ActiveFilterChip = {
  id: string;
  fieldId: IssueFilterFieldId;
  label: string;
  value: string;
  /** For multi-select: which exact value to remove. */
  multiValue?: string;
};

function monthRange(reference = new Date()) {
  // UTC calendar month — same convention as Analytics MoM / trend buckets and custom range.
  const y = reference.getUTCFullYear();
  const m = reference.getUTCMonth();
  const from = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  const to = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
  return { from, to };
}

function isoToDateInput(iso: string) {
  const d = new Date(iso);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseOptionalNumber(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Tri-state and boolean keys stored as "" | "true" | "false" in URL state. */
const BOOL_FILTER_KEYS = ["deviceChanged", "pmmReplaced", "jordanReported", "sshStatus", "diskHealth"] as const;

function parseTriStateBool(raw: string): "" | "true" | "false" {
  if (raw === "true" || raw === "false") return raw;
  return "";
}

/** Readings that can also be filtered by "Not recorded". */
const READING_BOOL_KEYS: readonly string[] = ["sshStatus", "diskHealth"];

function parseReadingFilter(raw: IssuesFilterState["sshStatus"]): boolean | "notRecorded" | undefined {
  return raw === "notRecorded" ? raw : parseBool(raw);
}

function parseBool(raw: "" | "true" | "false"): boolean | undefined {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}

function emptyMulti(): string[] {
  return [];
}

/** Case-insensitive dedupe for multi-select filter arrays. */
export function normalizeMultiFilterValues(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    const key = value.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/** Single normalization pass for all filter state mutations (UI, URL, reset). */
export function normalizeIssuesFilterState(state: IssuesFilterState): IssuesFilterState {
  const next: IssuesFilterState = { ...state };
  for (const key of MULTI_VALUE_FILTER_KEYS) {
    const value = next[key as keyof IssuesFilterState];
    if (Array.isArray(value)) {
      Object.assign(next, { [key]: normalizeMultiFilterValues(value) });
    }
  }
  for (const key of BOOL_FILTER_KEYS) {
    const raw = String(next[key as keyof IssuesFilterState] ?? "");
    const notRecorded = raw === "notRecorded" && READING_BOOL_KEYS.includes(key);
    Object.assign(next, { [key]: notRecorded ? raw : parseTriStateBool(raw) });
  }
  if (!(next.visitStatus in VISIT_STATUS_LABELS)) next.visitStatus = "";
  next.globalSearch = state.globalSearch.trim();
  return next;
}

export function defaultFilterState(): IssuesFilterState {
  const month = monthRange();
  return {
    globalSearch: "",
    dateMode: "all",
    fromDate: isoToDateInput(month.from.toISOString()),
    toDate: isoToDateInput(month.to.toISOString()),
    vehicleNumber: emptyMulti(),
    deviceImei: emptyMulti(),
    issueType: emptyMulti(),
    deviceTickets: emptyMulti(),
    softwareVersion: emptyMulti(),
    pmmSoftware: emptyMulti(),
    motherboardType: emptyMulti(),
    pmmType: emptyMulti(),
    ssdType: emptyMulti(),
    motherboardIssue: emptyMulti(),
    pmmIssue: emptyMulti(),
    ssdIssue: emptyMulti(),
    otherIssue: emptyMulti(),
    deviceChanged: "",
    pmmReplaced: "",
    ssd: "",
    motherboard: "",
    sataCable: "",
    imeiChanged: "",
    simChanged: "",
    jordanReported: "",
    visitStatus: "",
    jordanReviewedBy: emptyMulti(),
    createdBy: "",
    editedBy: "",
    flespiStatus: emptyMulti(),
    screenStatus: emptyMulti(),
    dotmatrixStatus: emptyMulti(),
    sshStatus: "",
    diskHealth: "",
    powerOnHoursMin: "",
    powerOnHoursMax: "",
    powerCyclesMin: "",
    powerCyclesMax: "",
    powerOffCountMin: "",
    powerOffCountMax: "",
    lifetimeMin: "",
    lifetimeMax: "",
  };
}

function toQueryMulti(values: string[]): TextFilterValue | undefined {
  const cleaned = normalizeMultiFilterValues(normalizeTextFilterValues(values));
  if (cleaned.length === 0) return undefined;
  return cleaned.length === 1 ? cleaned[0] : cleaned;
}

export function toIssueQueryFilters(state: IssuesFilterState): IssueQueryFilters {
  const filters: IssueQueryFilters = {};

  if (state.globalSearch.trim()) filters.globalSearch = state.globalSearch.trim();

  filters.vehicleNumber = toQueryMulti(state.vehicleNumber);
  filters.deviceImei = toQueryMulti(state.deviceImei);
  filters.issueType = toQueryMulti(state.issueType);
  filters.deviceTickets = toQueryMulti(state.deviceTickets);
  filters.softwareVersion = toQueryMulti(state.softwareVersion);
  filters.pmmSoftware = toQueryMulti(state.pmmSoftware);
  filters.motherboardType = toQueryMulti(state.motherboardType);
  filters.pmmType = toQueryMulti(state.pmmType);
  filters.ssdType = toQueryMulti(state.ssdType);
  filters.motherboardIssue = toQueryMulti(state.motherboardIssue);
  filters.pmmIssue = toQueryMulti(state.pmmIssue);
  filters.ssdIssue = toQueryMulti(state.ssdIssue);
  filters.otherIssue = toQueryMulti(state.otherIssue);
  filters.flespiStatus = toQueryMulti(state.flespiStatus);
  filters.screenStatus = toQueryMulti(state.screenStatus);
  filters.dotmatrixStatus = toQueryMulti(state.dotmatrixStatus);
  if (state.visitStatus) filters.visitStatus = state.visitStatus;
  filters.jordanReviewedBy = toQueryMulti(state.jordanReviewedBy);

  if (state.ssd) filters.ssd = state.ssd;
  if (state.motherboard) filters.motherboard = state.motherboard;
  if (state.sataCable) filters.sataCable = state.sataCable;
  if (state.imeiChanged.trim()) filters.imeiChanged = state.imeiChanged.trim();
  if (state.simChanged.trim()) filters.simChanged = state.simChanged.trim();
  if (state.createdBy.trim()) filters.createdBy = state.createdBy.trim();
  if (state.editedBy.trim()) filters.editedBy = state.editedBy.trim();

  const deviceChanged = parseBool(state.deviceChanged);
  if (deviceChanged !== undefined) filters.deviceChanged = deviceChanged;
  const pmmReplaced = parseBool(state.pmmReplaced);
  if (pmmReplaced !== undefined) filters.pmmReplaced = pmmReplaced;
  const jordanReported = parseBool(state.jordanReported);
  if (jordanReported !== undefined) filters.jordanReported = jordanReported;
  const ssh = parseReadingFilter(state.sshStatus);
  if (ssh !== undefined) filters.sshStatus = ssh;
  const disk = parseReadingFilter(state.diskHealth);
  if (disk !== undefined) filters.diskHealth = disk;

  const setRange = (
    minKey: keyof IssueQueryFilters,
    maxKey: keyof IssueQueryFilters,
    minRaw: string,
    maxRaw: string,
  ) => {
    const min = parseOptionalNumber(minRaw);
    const max = parseOptionalNumber(maxRaw);
    if (min !== undefined) (filters as Record<string, number>)[minKey as string] = min;
    if (max !== undefined) (filters as Record<string, number>)[maxKey as string] = max;
  };
  setRange("powerOnHoursMin", "powerOnHoursMax", state.powerOnHoursMin, state.powerOnHoursMax);
  setRange("powerCyclesMin", "powerCyclesMax", state.powerCyclesMin, state.powerCyclesMax);
  setRange("powerOffCountMin", "powerOffCountMax", state.powerOffCountMin, state.powerOffCountMax);
  setRange("lifetimeMin", "lifetimeMax", state.lifetimeMin, state.lifetimeMax);

  if (state.dateMode === "current_month") {
    const { from, to } = monthRange();
    filters.createdFrom = from.toISOString();
    filters.createdTo = to.toISOString();
  } else if (state.dateMode === "range") {
    if (state.fromDate) {
      filters.createdFrom = new Date(`${state.fromDate}T00:00:00.000Z`).toISOString();
    }
    if (state.toDate) {
      filters.createdTo = new Date(`${state.toDate}T23:59:59.999Z`).toISOString();
    }
  }

  return filters;
}

function isMultiKey(key: string): boolean {
  return (MULTI_VALUE_FILTER_KEYS as readonly string[]).includes(key);
}

export function isIssueFilterFieldActive(state: IssuesFilterState, fieldId: IssueFilterFieldId): boolean {
  const field = getIssueFilterField(fieldId);
  if (!field) return false;

  if (fieldId === "date") return state.dateMode !== "all";
  if (fieldId === "globalSearch") return Boolean(state.globalSearch.trim());

  if (field.control === "numericRange") {
    const [minKey, maxKey] = field.stateKeys;
    return Boolean(
      String(state[minKey as keyof IssuesFilterState] ?? "").trim() ||
        String(state[maxKey as keyof IssuesFilterState] ?? "").trim(),
    );
  }

  const key = field.stateKeys[0] as keyof IssuesFilterState;
  const value = state[key];
  if (Array.isArray(value)) return normalizeMultiFilterValues(value).length > 0;
  if ((BOOL_FILTER_KEYS as readonly string[]).includes(String(key))) {
    return value === "true" || value === "false" || value === "notRecorded";
  }
  return typeof value === "string" ? value.trim().length > 0 : Boolean(value);
}

export function getActiveFilterChips(state: IssuesFilterState): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  for (const field of ISSUE_FILTER_FIELDS) {
    if (!isIssueFilterFieldActive(state, field.id)) continue;
    if (field.id === "globalSearch") continue;

    if (field.control === "multiAutocomplete" || isMultiKey(field.stateKeys[0])) {
      const values = normalizeMultiFilterValues(
        state[field.stateKeys[0] as keyof IssuesFilterState] as string[],
      );
      for (const value of values) {
        chips.push({
          id: `${field.id}:${value.toLocaleLowerCase()}`,
          fieldId: field.id,
          label: field.label,
          value,
          multiValue: value,
        });
      }
      continue;
    }

    chips.push({
      id: field.id,
      fieldId: field.id,
      label: field.label,
      value: formatFilterChipValue(state, field.id),
    });
  }

  if (state.globalSearch.trim()) {
    chips.unshift({
      id: "globalSearch",
      fieldId: "globalSearch",
      label: "Search",
      value: state.globalSearch.trim(),
    });
  }

  return chips;
}

const INLINE_CHIP_ID_SET = new Set<string>(INLINE_MULTI_CHIP_FILTER_IDS);

/** Chips shown in the toolbar row (excludes inline multi-select controls). */
export function getToolbarFilterChips(state: IssuesFilterState): ActiveFilterChip[] {
  return getActiveFilterChips(state).filter((chip) => !INLINE_CHIP_ID_SET.has(chip.fieldId));
}

export function countActiveFilters(state: IssuesFilterState): number {
  let count = 0;
  for (const field of ISSUE_FILTER_FIELDS) {
    if (!isIssueFilterFieldActive(state, field.id)) continue;
    count += 1;
  }
  return count;
}

export function clearFilterField(state: IssuesFilterState, fieldId: IssueFilterFieldId): IssuesFilterState {
  const field = getIssueFilterField(fieldId);
  if (!field) return state;
  const next = { ...state };
  const defaults = defaultFilterState();

  for (const key of field.stateKeys) {
    const def = defaults[key as keyof IssuesFilterState];
    (next as Record<string, unknown>)[key] = Array.isArray(def) ? [] : (def ?? "");
  }
  if (fieldId === "date") next.dateMode = "all";
  return next;
}

export function removeFilterChip(state: IssuesFilterState, chip: ActiveFilterChip): IssuesFilterState {
  if (chip.multiValue != null) {
    const field = getIssueFilterField(chip.fieldId);
    if (!field) return state;
    const key = field.stateKeys[0] as keyof IssuesFilterState;
    const current = state[key];
    if (!Array.isArray(current)) return clearFilterField(state, chip.fieldId);
    return {
      ...state,
      [key]: current.filter(
        (v) => v.toLocaleLowerCase() !== chip.multiValue!.toLocaleLowerCase(),
      ),
    };
  }
  return clearFilterField(state, chip.fieldId);
}

export function formatFilterChipValue(state: IssuesFilterState, fieldId: IssueFilterFieldId): string {
  const field = getIssueFilterField(fieldId);
  if (!field) return "";

  if (fieldId === "date") {
    if (state.dateMode === "current_month") return "Current month";
    if (state.dateMode === "range") {
      return [state.fromDate, state.toDate].filter(Boolean).join(" → ") || "Custom range";
    }
    return "All time";
  }

  if (field.control === "boolean") {
    const key = field.stateKeys[0] as keyof IssuesFilterState;
    const v = state[key];
    if (v === "true") return "Yes";
    if (v === "false") return "No";
    if (v === "notRecorded") return "Not recorded";
    return String(v);
  }

  if (field.control === "triStateText") {
    const key = field.stateKeys[0] as keyof IssuesFilterState;
    const v = String(state[key] ?? "").trim();
    if (v === "true") return "Has change";
    if (v === "false" || v.toLowerCase() === "no" || v.toLowerCase() === "no change") return "No change";
    return v;
  }

  if (field.control === "numericRange") {
    const min = String(state[field.stateKeys[0] as keyof IssuesFilterState] ?? "").trim();
    const max = String(state[field.stateKeys[1] as keyof IssuesFilterState] ?? "").trim();
    if (min && max) return `${min} – ${max}`;
    if (min) return `≥ ${min}`;
    if (max) return `≤ ${max}`;
    return "";
  }

  const key = field.stateKeys[0] as keyof IssuesFilterState;
  const value = state[key];
  if (Array.isArray(value)) return value.join(", ");
  if (fieldId === "visitStatus") return visitStatusLabel(String(value));
  return String(value ?? "").trim();
}

export function describeFilterState(state: IssuesFilterState): string[] {
  const summaries: string[] = [];
  for (const field of ISSUE_FILTER_FIELDS) {
    if (!isIssueFilterFieldActive(state, field.id)) continue;
    if (field.id === "globalSearch") {
      summaries.push(`Search: ${state.globalSearch.trim()}`);
      continue;
    }
    if (field.control === "multiAutocomplete" || isMultiKey(field.stateKeys[0])) {
      const values = normalizeMultiFilterValues(
        state[field.stateKeys[0] as keyof IssuesFilterState] as string[],
      );
      if (values.length > 0) summaries.push(`${field.label}: ${values.join(", ")}`);
      continue;
    }
    summaries.push(`${field.label}: ${formatFilterChipValue(state, field.id)}`);
  }
  return summaries;
}

function parseLegacyOrMulti(raw: string | null, all: string[]): string[] {
  if (all.length > 0) return normalizeMultiFilterValues(all);
  if (raw == null || raw.trim() === "") return [];
  // Legacy: single string, or JSON array
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return normalizeMultiFilterValues(parsed.map((v) => String(v)));
      }
    } catch {
      /* fall through */
    }
  }
  return normalizeMultiFilterValues([raw]);
}

/** Compact URL serialization — only non-default values. */
export function serializeFiltersToParams(state: IssuesFilterState): URLSearchParams {
  const params = new URLSearchParams();
  const defaults = defaultFilterState();
  const omitDateDefaults = new Set(["fromDate", "toDate"]);

  for (const [key, value] of Object.entries(state) as [keyof IssuesFilterState, IssuesFilterState[keyof IssuesFilterState]][]) {
    if (omitDateDefaults.has(key as string) && state.dateMode !== "range") continue;
    const def = defaults[key];

    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      for (const item of value) {
        if (item.trim()) params.append(String(key), item);
      }
      continue;
    }

    if (value === def) continue;
    if (typeof value === "string" && value.trim() === "" && def === "") continue;
    params.set(String(key), String(value));
  }
  return params;
}

/**
 * Preserve unrelated URL parameters while replacing the complete filter state.
 * Multi-select keys must use append(), otherwise URLSearchParams.set() collapses
 * repeated values to the last selection.
 */
export function mergeFiltersIntoParams(
  currentParams: URLSearchParams,
  state: IssuesFilterState,
): URLSearchParams {
  const merged = new URLSearchParams(currentParams);
  for (const key of Object.keys(defaultFilterState())) {
    merged.delete(key);
  }
  // Drop legacy workflow status and description-based filters from URLs.
  merged.delete("status");
  for (const key of DEPRECATED_FILTER_PARAM_KEYS) {
    merged.delete(key);
  }
  for (const [key, value] of serializeFiltersToParams(state).entries()) {
    merged.append(key, value);
  }
  return merged;
}

export function parseFiltersFromParams(params: URLSearchParams): IssuesFilterState {
  const state = defaultFilterState();

  for (const key of Object.keys(state) as (keyof IssuesFilterState)[]) {
    if (isMultiKey(String(key))) {
      (state as unknown as Record<string, string[]>)[String(key)] = parseLegacyOrMulti(
        params.get(String(key)),
        params.getAll(String(key)),
      );
      continue;
    }
    const raw = params.get(String(key));
    if (raw === null) continue;
    (state as unknown as Record<string, string>)[String(key)] = raw;
  }

  if (state.dateMode !== "all" && state.dateMode !== "current_month" && state.dateMode !== "range") {
    state.dateMode = "all";
  }

  return normalizeIssuesFilterState(state);
}

function canonicalFilterSearchParams(state: IssuesFilterState): string {
  const normalized: IssuesFilterState = { ...state };
  for (const key of MULTI_VALUE_FILTER_KEYS) {
    const value = normalized[key as keyof IssuesFilterState];
    if (Array.isArray(value)) {
      const sorted = [...normalizeMultiFilterValues(value)].sort((a, b) => a.localeCompare(b));
      Object.assign(normalized, { [key]: sorted });
    }
  }
  const entries = [...serializeFiltersToParams(normalized).entries()].sort(([aKey, aVal], [bKey, bVal]) => {
    const keyCmp = aKey.localeCompare(bKey);
    return keyCmp !== 0 ? keyCmp : aVal.localeCompare(bVal);
  });
  return new URLSearchParams(entries).toString();
}

export function filtersEqual(a: IssuesFilterState, b: IssuesFilterState): boolean {
  return canonicalFilterSearchParams(a) === canonicalFilterSearchParams(b);
}
