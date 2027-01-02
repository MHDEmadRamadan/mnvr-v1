import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adminActions, technicianEditEnd, visitStatusLabel } from "@/lib/issues/lifecycle";
import { editRefusal } from "@/lib/issues/edit-permission";
import { parseFiltersFromParams, serializeFiltersToParams, toIssueQueryFilters, getToolbarFilterChips } from "@/lib/issue-filters";
import { issueQueryFiltersToRpcPayload } from "@/lib/issues/filter-rpc";

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

describe("technicianEditEnd", () => {
  it("is open for records without a status", () => assert.equal(technicianEditEnd({}), "always"));
  it("follows the 24 hours of a normal visit", () => {
    const end = at(HOUR);
    assert.equal(technicianEditEnd({ visitStatus: "resolved", editWindowEndsAt: end }), end);
    assert.equal(technicianEditEnd({ visitStatus: "resolved", editWindowEndsAt: at(-1) }), null);
  });
  it("is open in Monitoring and shut once a Jordan visit is resolved", () => {
    const end = at(HOUR);
    assert.equal(technicianEditEnd({ visitStatus: "monitoring", jordanReported: true, monitoringEndsAt: end }), end);
    assert.equal(technicianEditEnd({ visitStatus: "resolved", jordanReported: true, monitoringEndsAt: end }), null);
  });
  it("uses an exception, and the later of two ends", () => {
    const soon = at(HOUR), late = at(20 * HOUR);
    assert.equal(technicianEditEnd({ visitStatus: "closed", editExceptionEndsAt: soon }), soon);
    assert.equal(technicianEditEnd({ visitStatus: "resolved", editWindowEndsAt: soon, editExceptionEndsAt: late }), late);
    assert.equal(technicianEditEnd({ visitStatus: "closed", editExceptionEndsAt: at(-1) }), null);
  });
});

describe("editRefusal with a lifecycle", () => {
  const closed = { createdById: "a", visitStatus: "closed" as const };
  it("refuses the technician and never the Admin", () => {
    assert.match(editRefusal(closed, { isAdmin: false, userId: "a" }) ?? "", /editing time/);
    assert.equal(editRefusal(closed, { isAdmin: true, userId: "b" }), null);
  });
});

describe("adminActions", () => {
  it("offers only the steps the rules allow", () => {
    assert.deepEqual(adminActions({}), []);
    assert.deepEqual(adminActions({ visitStatus: "monitoring", jordanReported: true }), ["confirm_resolution", "administrative_close"]);
    assert.deepEqual(adminActions({ visitStatus: "resolved", jordanReported: true }), ["close", "grant_exception"]);
    assert.deepEqual(adminActions({ visitStatus: "closed", jordanReported: true }), ["reopen", "grant_exception"]);
    assert.deepEqual(adminActions({ visitStatus: "closed", jordanReported: false }), ["grant_exception"]);
  });
});

describe("visit status filter", () => {
  it("survives the address and reaches the database", () => {
    const state = parseFiltersFromParams(new URLSearchParams("visitStatus=monitoring"));
    assert.equal(serializeFiltersToParams(state).get("visitStatus"), "monitoring");
    assert.equal(issueQueryFiltersToRpcPayload(toIssueQueryFilters(state)).visitStatus, "monitoring");
    assert.deepEqual(getToolbarFilterChips(state).map((c) => `${c.label}: ${c.value}`), ["Visit status: Monitoring"]);
  });
  it("ignores an unknown value", () => assert.equal(parseFiltersFromParams(new URLSearchParams("visitStatus=pending")).visitStatus, ""));
  it("names a missing status", () => assert.equal(visitStatusLabel(null), "No status"));
});
