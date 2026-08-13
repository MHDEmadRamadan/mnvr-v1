import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ADVANCED_ISSUE_FILTER_FIELDS,
  DEPRECATED_FILTER_PARAM_KEYS,
  INLINE_MULTI_CHIP_FILTER_IDS,
  ISSUE_FILTER_FIELDS,
  MULTI_VALUE_FILTER_KEYS,
  PRIMARY_ISSUE_FILTER_IDS,
} from "@/config/issue-filter-catalog";
import {
  countActiveFilters,
  defaultFilterState,
  describeFilterState,
  filtersEqual,
  getActiveFilterChips,
  getToolbarFilterChips,
  isIssueFilterFieldActive,
  mergeFiltersIntoParams,
  normalizeIssuesFilterState,
  normalizeMultiFilterValues,
  parseFiltersFromParams,
  removeFilterChip,
  serializeFiltersToParams,
  toIssueQueryFilters,
} from "@/lib/issue-filters";
import { GLOBAL_SEARCH_FIELDS } from "@/lib/issues-query";
import {
  issueQueryFiltersToRpcPayload,
  sanitizeIssueFilterRpcPayload,
} from "@/lib/issues/filter-rpc";
import {
  buildActiveFilterClauses,
  buildDateFilterClause,
  buildOrFilterGroupClauses,
  describeActiveFilterExpression,
} from "@/lib/issues/filter-combine";
describe("issue filter catalog", () => {
  it("exposes primary filters without workflow status", () => {
    assert.ok(PRIMARY_ISSUE_FILTER_IDS.includes("globalSearch"));
    assert.ok(PRIMARY_ISSUE_FILTER_IDS.includes("date"));
    assert.ok(!(PRIMARY_ISSUE_FILTER_IDS as readonly string[]).includes("status"));
    assert.ok(PRIMARY_ISSUE_FILTER_IDS.includes("vehicleNumber"));
    assert.ok(PRIMARY_ISSUE_FILTER_IDS.includes("deviceImei"));
    assert.ok(PRIMARY_ISSUE_FILTER_IDS.includes("issueType"));
  });

  it("lists every multi-autocomplete field for inline chip exclusion", () => {
    const multiIds = ISSUE_FILTER_FIELDS.filter((f) => f.control === "multiAutocomplete").map((f) => f.id);
    assert.deepEqual([...INLINE_MULTI_CHIP_FILTER_IDS].sort(), [...multiIds].sort());
  });

  it("covers every multi-value state key in the catalog", () => {
    const catalogKeys = new Set(
      ISSUE_FILTER_FIELDS.flatMap((f) => f.stateKeys).filter((k) =>
        (MULTI_VALUE_FILTER_KEYS as readonly string[]).includes(k),
      ),
    );
    for (const key of MULTI_VALUE_FILTER_KEYS) {
      assert.ok(catalogKeys.has(key), `missing catalog entry for multi key ${key}`);
    }
  });
});

describe("normalizeIssuesFilterState", () => {
  it("dedupes multi values and rejects invalid booleans", () => {
    const next = normalizeIssuesFilterState({
      ...defaultFilterState(),
      vehicleNumber: ["ABC", "abc"],
      sshStatus: "maybe" as "" | "true" | "false",
    });
    assert.deepEqual(next.vehicleNumber, ["ABC"]);
    assert.equal(next.sshStatus, "");
  });
});

describe("issue filter URL + query mapping", () => {
  it("round-trips multi-value filters through URL params", () => {
    const state = normalizeIssuesFilterState({
      ...defaultFilterState(),
      issueType: ["LV", "Out of warranty"],
      motherboardIssue: ["RAM", "Power"],
      vehicleNumber: ["TEST-75"],
    });
    const parsed = parseFiltersFromParams(serializeFiltersToParams(state));
    assert.deepEqual(parsed.issueType, ["LV", "Out of warranty"]);
    assert.deepEqual(parsed.motherboardIssue, ["RAM", "Power"]);
    assert.deepEqual(parsed.vehicleNumber, ["TEST-75"]);
  });

  it("preserves every Issue Type while merging filters into the page URL", () => {
    const state = {
      ...defaultFilterState(),
      issueType: ["LV", "SSD Issue", "PMM Issue"],
    };
    const merged = mergeFiltersIntoParams(
      new URLSearchParams("view=compact&issueType=stale"),
      state,
    );

    assert.equal(merged.get("view"), "compact");
    assert.deepEqual(merged.getAll("issueType"), ["LV", "SSD Issue", "PMM Issue"]);
    assert.deepEqual(parseFiltersFromParams(merged).issueType, ["LV", "SSD Issue", "PMM Issue"]);
  });

  it("strips legacy workflow status from URLs", () => {
    const merged = mergeFiltersIntoParams(
      new URLSearchParams("status=open&issueType=LV"),
      defaultFilterState(),
    );
    assert.equal(merged.get("status"), null);
    assert.equal(merged.get("issueType"), null);
  });

  it("strips legacy description-based filter params from URLs", () => {
    const legacy = new URLSearchParams(
      "description=foo&vehicleDescription=bar&deviceDescription=baz&summarySsd=ssd&view=compact",
    );
    const merged = mergeFiltersIntoParams(legacy, defaultFilterState());
    for (const key of DEPRECATED_FILTER_PARAM_KEYS) {
      assert.equal(merged.get(key), null, `expected ${key} to be stripped`);
    }
    assert.equal(merged.get("view"), "compact");
  });

  it("treats filter states as equal regardless of multi-value order", () => {
    const a = { ...defaultFilterState(), issueType: ["LV", "SSD Issue"] };
    const b = { ...defaultFilterState(), issueType: ["SSD Issue", "LV"] };
    assert.ok(filtersEqual(a, b));
  });

  it("maps multi-select UI state into query filters without workflow status", () => {
    const q = toIssueQueryFilters({
      ...defaultFilterState(),
      motherboardIssue: ["RAM", "Power"],
      pmmIssue: ["FW Update"],
      ssdIssue: ["I/O"],
      deviceChanged: "true",
      vehicleNumber: ["V-1", "V-2"],
      deviceImei: ["111", "222"],
      issueType: ["LV", "SSD Issue"],
    });
    assert.deepEqual(q.motherboardIssue, ["RAM", "Power"]);
    assert.equal(q.pmmIssue, "FW Update");
    assert.equal(q.ssdIssue, "I/O");
    assert.equal(q.deviceChanged, true);
    assert.deepEqual(q.vehicleNumber, ["V-1", "V-2"]);
    assert.deepEqual(q.deviceImei, ["111", "222"]);
    assert.deepEqual(q.issueType, ["LV", "SSD Issue"]);
    assert.equal((q as { status?: unknown }).status, undefined);
  });

  it("counts active filter fields (not duplicate inline chips)", () => {
    const state = {
      ...defaultFilterState(),
      vehicleNumber: ["V-1"],
      deviceImei: ["111"],
      issueType: ["LV"],
      dateMode: "current_month" as const,
    };
    assert.equal(countActiveFilters(state), 4);
    assert.equal(getToolbarFilterChips(state).length, 1);
    assert.ok(getToolbarFilterChips(state).some((c) => c.fieldId === "date"));
  });

  it("default range picker dates use UTC calendar month bounds", () => {
    const state = defaultFilterState();
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, "0");
    assert.equal(state.fromDate, `${y}-${m}-01`);
    const last = new Date(Date.UTC(y, now.getUTCMonth() + 1, 0)).getUTCDate();
    assert.equal(state.toDate, `${y}-${m}-${String(last).padStart(2, "0")}`);
  });

  it("describes inline multi fields as grouped summaries", () => {
    const summary = describeFilterState({
      ...defaultFilterState(),
      vehicleNumber: ["A", "B"],
      issueType: ["LV"],
    });
    assert.deepEqual(summary, ["Vehicle Number: A, B", "Issue Type: LV"]);
  });

  it("removes multi chips case-insensitively", () => {
    const state = { ...defaultFilterState(), vehicleNumber: ["ABC-1", "XYZ-9"] };
    const chip = getActiveFilterChips(state).find((c) => c.multiValue === "ABC-1");
    assert.ok(chip);
    const next = removeFilterChip(state, { ...chip!, multiValue: "abc-1" });
    assert.deepEqual(next.vehicleNumber, ["XYZ-9"]);
  });

  it("detects active fields consistently", () => {
    const state = { ...defaultFilterState(), sshStatus: "maybe" as "" | "true" | "false" };
    assert.equal(isIssueFilterFieldActive(normalizeIssuesFilterState(state), "sshStatus"), false);
    assert.equal(isIssueFilterFieldActive({ ...defaultFilterState(), sshStatus: "true" }, "sshStatus"), true);
  });
});

describe("shared filter RPC payload", () => {
  it("serializes multi-value filters as JSON arrays without workflow status", () => {
    const payload = issueQueryFiltersToRpcPayload({
      issueType: ["LV", "SSD Issue", "PMM Issue"],
      motherboardIssue: ["RAM", "Power"],
      pmmIssue: "FW Update",
      vehicleNumber: ["74108520"],
      deviceImei: ["123", "456"],
    });
    assert.deepEqual(payload.issueType, ["LV", "SSD Issue", "PMM Issue"]);
    assert.deepEqual(payload.motherboardIssue, ["RAM", "Power"]);
    assert.equal(payload.pmmIssue, "FW Update");
    assert.equal(payload.vehicleNumber, "74108520");
    assert.deepEqual(payload.deviceImei, ["123", "456"]);
    assert.equal(payload.status, undefined);
  });

  it("serializes boolean filters into the RPC payload", () => {
    const payload = issueQueryFiltersToRpcPayload({
      issueType: "LV",
      deviceChanged: true,
      sshStatus: false,
    });
    assert.equal(payload.issueType, "LV");
    assert.equal(payload.deviceChanged, true);
    assert.equal(payload.sshStatus, false);
  });
});

describe("global search coverage", () => {
  it("documents SQL-backed searchable fields without description columns", () => {
    assert.ok(GLOBAL_SEARCH_FIELDS.includes("device.imei"));
    assert.ok(GLOBAL_SEARCH_FIELDS.includes("vehicle.vehicle_number"));
    assert.ok(GLOBAL_SEARCH_FIELDS.includes("hardware.pmm_type"));
    assert.ok(GLOBAL_SEARCH_FIELDS.includes("storage.ssd_type"));
    assert.ok(!(GLOBAL_SEARCH_FIELDS as readonly string[]).includes("description"));
    assert.ok(!(GLOBAL_SEARCH_FIELDS as readonly string[]).includes("device.description"));
    assert.ok(!(GLOBAL_SEARCH_FIELDS as readonly string[]).includes("vehicle.description"));
  });
});

describe("filter combination semantics", () => {
  it("ORs multi values inside the same field", () => {
    const expr = describeActiveFilterExpression({ ssdIssue: ["A", "B"] });
    assert.equal(expr, "(ssdIssue=A OR ssdIssue=B)");
    const clauses = buildActiveFilterClauses({ ssdIssue: ["A", "B"] });
    assert.equal(clauses.length, 1);
    assert.deepEqual(clauses[0], { kind: "text", key: "ssdIssue", values: ["A", "B"] });
  });

  it("ANDs Vehicle Number and IMEI across fields", () => {
    const expr = describeActiveFilterExpression({
      vehicleNumber: "55555555",
      deviceImei: "8687100000002",
    });
    assert.equal(expr, "deviceImei=8687100000002 AND vehicleNumber=55555555");
  });

  it("ANDs Vehicle Number and PMM Issue across fields", () => {
    const expr = describeActiveFilterExpression({
      vehicleNumber: "55555555",
      pmmIssue: "CAM V",
    });
    assert.equal(expr, "pmmIssue=CAM V AND vehicleNumber=55555555");
  });

  it("ANDs Vehicle, IMEI, and Global Search across fields", () => {
    const expr = describeActiveFilterExpression({
      vehicleNumber: "55555555",
      deviceImei: "8687100000002",
      globalSearch: "CAM",
    });
    assert.equal(
      expr,
      "deviceImei=8687100000002 AND globalSearch=CAM AND vehicleNumber=55555555",
    );
  });

  it("ANDs Date Range with field filters", () => {
    const expr = describeActiveFilterExpression({
      vehicleNumber: "55555555",
      deviceImei: "8687100000002",
      createdFrom: "2026-07-01T00:00:00.000Z",
      createdTo: "2026-07-31T23:59:59.999Z",
    });
    assert.equal(
      expr,
      "deviceImei=8687100000002 AND vehicleNumber=55555555 AND (createdAt>=2026-07-01T00:00:00.000Z AND createdAt<=2026-07-31T23:59:59.999Z)",
    );
    assert.ok(buildDateFilterClause({ createdFrom: "2026-07-01T00:00:00.000Z" }));
    assert.equal(
      buildOrFilterGroupClauses({ createdFrom: "2026-07-01T00:00:00.000Z" }).length,
      0,
    );
  });

  it("ORs multiple PMM Issue values within the same field", () => {
    const expr = describeActiveFilterExpression({
      pmmIssue: ["CAM V", "CAM GND", "FW Update"],
    });
    assert.equal(expr, "(pmmIssue=CAM V OR pmmIssue=CAM GND OR pmmIssue=FW Update)");
  });

  it("ANDs different fields including Motherboard Issue", () => {
    const expr = describeActiveFilterExpression({
      vehicleNumber: "55555555",
      deviceImei: "8687100000002",
      pmmIssue: "CAM V",
      motherboardIssue: "RAM",
    });
    assert.match(expr, /vehicleNumber=55555555/);
    assert.match(expr, /deviceImei=8687100000002/);
    assert.match(expr, /pmmIssue=CAM V/);
    assert.match(expr, /motherboardIssue=RAM/);
    assert.match(expr, / AND /);
    assert.doesNotMatch(expr, / OR vehicleNumber|vehicleNumber=.* OR /);
  });

  it("restores filter state from URL after refresh simulation", () => {
    const state = normalizeIssuesFilterState({
      ...defaultFilterState(),
      vehicleNumber: ["55555555"],
      deviceImei: ["8687100000002"],
      pmmIssue: ["CAM V"],
      dateMode: "current_month",
    });
    const url = mergeFiltersIntoParams(new URLSearchParams(), state);
    const restored = parseFiltersFromParams(url);
    assert.deepEqual(restored.vehicleNumber, ["55555555"]);
    assert.deepEqual(restored.deviceImei, ["8687100000002"]);
    assert.deepEqual(restored.pmmIssue, ["CAM V"]);
    assert.equal(restored.dateMode, "current_month");
    assert.equal(
      describeActiveFilterExpression(toIssueQueryFilters(restored)),
      describeActiveFilterExpression(toIssueQueryFilters(state)),
    );
  });

  it("clearing filters resets state, URL params, and active clauses", () => {
    const dirty = normalizeIssuesFilterState({
      ...defaultFilterState(),
      ssdIssue: ["SSD Failure"],
      pmmIssue: ["PMM Failure"],
      vehicleNumber: ["123"],
      deviceImei: ["456"],
      issueType: ["LV"],
    });
    assert.ok(countActiveFilters(dirty) > 0);

    const cleared = defaultFilterState();
    assert.equal(countActiveFilters(cleared), 0);
    assert.deepEqual(buildActiveFilterClauses(toIssueQueryFilters(cleared)), []);

    const params = mergeFiltersIntoParams(
      new URLSearchParams("status=open&ssdIssue=SSD+Failure&view=compact"),
      cleared,
    );
    assert.equal(params.get("status"), null);
    assert.equal(params.get("ssdIssue"), null);
    assert.equal(params.get("view"), "compact");
    assert.deepEqual(parseFiltersFromParams(params), defaultFilterState());
  });

  it("reset filters restores the provided baseline state", () => {
    const baseline = normalizeIssuesFilterState({
      ...defaultFilterState(),
      vehicleNumber: ["BASE-1"],
      issueType: ["LV"],
    });
    const dirty = normalizeIssuesFilterState({
      ...baseline,
      deviceImei: ["999"],
      pmmIssue: ["CAM V"],
    });
    assert.notDeepEqual(dirty, baseline);
    assert.deepEqual(baseline, normalizeIssuesFilterState(baseline));
    assert.equal(countActiveFilters(baseline), 2);
    assert.equal(countActiveFilters(dirty), 4);
  });
});

describe("normalizeMultiFilterValues", () => {
  it("trims and dedupes case-insensitively", () => {
    assert.deepEqual(normalizeMultiFilterValues([" LV ", "lv", "SSD Issue"]), ["LV", "SSD Issue"]);
  });
});

describe("advanced filter catalog", () => {
  it("includes device status fields but not workflow status or description filters", () => {
    const ids = ADVANCED_ISSUE_FILTER_FIELDS.map((f) => f.id);
    assert.ok(ids.includes("flespiStatus"));
    assert.ok(ids.includes("screenStatus"));
    assert.ok(ids.includes("dotmatrixStatus"));
    assert.ok(ids.includes("sshStatus"));
    assert.ok(!(ids as string[]).includes("status"));
    for (const key of DEPRECATED_FILTER_PARAM_KEYS) {
      assert.ok(!(ids as string[]).includes(key), `description filter ${key} should be removed`);
    }
  });

  it("wires Tickets filter to database-backed suggestions", () => {
    const tickets = ADVANCED_ISSUE_FILTER_FIELDS.find((f) => f.id === "deviceTickets");
    assert.ok(tickets);
    assert.equal(tickets?.suggestionField, "device_tickets");
  });

  it("does not fabricate preferred Issue Type options in the catalog", () => {
    const issueType = ISSUE_FILTER_FIELDS.find((f) => f.id === "issueType");
    assert.ok(issueType);
    assert.equal(issueType?.suggestionField, "issue_type");
    assert.equal(issueType?.enumOptions, undefined);
  });
});

describe("sanitizeIssueFilterRpcPayload", () => {
  it("keeps known filter keys and drops unknown keys", () => {
    const out = sanitizeIssueFilterRpcPayload({
      vehicleNumber: "12345",
      evilKey: "drop me",
      recycleBinOnly: true,
    });
    assert.deepEqual(out, { vehicleNumber: "12345", recycleBinOnly: true });
  });

  it("normalizes multi-value arrays and trims strings", () => {
    const out = sanitizeIssueFilterRpcPayload({
      pmmIssue: [" CAM V ", ""],
      createdFrom: " 2026-07-01 ",
    });
    assert.deepEqual(out, {
      pmmIssue: "CAM V",
      createdFrom: "2026-07-01",
    });
  });
});
