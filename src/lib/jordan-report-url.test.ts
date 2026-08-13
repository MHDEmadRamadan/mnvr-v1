import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isValidJordanReportUrlInput,
  normalizeJordanReportUrl,
  parseSafeJordanReportUrl,
} from "@/lib/jordan-report-url";

const TEAMS_URL =
  "https://teams.microsoft.com/l/message/19:abc@thread.tacv2/1234567890?groupId=111";

describe("jordan report URL", () => {
  it("accepts a valid Teams https URL", () => {
    assert.equal(parseSafeJordanReportUrl(TEAMS_URL), TEAMS_URL);
    assert.equal(isValidJordanReportUrlInput(TEAMS_URL), true);
    assert.equal(normalizeJordanReportUrl(TEAMS_URL), TEAMS_URL);
  });

  it("accepts http(s) URLs with surrounding whitespace", () => {
    assert.equal(parseSafeJordanReportUrl(`  ${TEAMS_URL}  `), TEAMS_URL);
    assert.equal(isValidJordanReportUrlInput(`  ${TEAMS_URL}  `), true);
  });

  it("treats empty or whitespace as valid and clears to empty", () => {
    assert.equal(parseSafeJordanReportUrl(""), null);
    assert.equal(parseSafeJordanReportUrl("   "), null);
    assert.equal(parseSafeJordanReportUrl(null), null);
    assert.equal(parseSafeJordanReportUrl(undefined), null);
    assert.equal(isValidJordanReportUrlInput(""), true);
    assert.equal(isValidJordanReportUrlInput("   "), true);
    assert.equal(normalizeJordanReportUrl(""), "");
    assert.equal(normalizeJordanReportUrl("   "), "");
  });

  it("rejects invalid and unsafe URLs", () => {
    assert.equal(parseSafeJordanReportUrl("not-a-url"), null);
    assert.equal(isValidJordanReportUrlInput("not-a-url"), false);
    assert.equal(parseSafeJordanReportUrl("javascript:alert(1)"), null);
    assert.equal(isValidJordanReportUrlInput("javascript:alert(1)"), false);
    assert.equal(parseSafeJordanReportUrl("data:text/html,hi"), null);
    assert.equal(parseSafeJordanReportUrl("file:///etc/passwd"), null);
    assert.equal(parseSafeJordanReportUrl("ftp://example.com/report"), null);
    assert.equal(parseSafeJordanReportUrl("https://user:pass@example.com/secret"), null);
  });

  it("is the gate used by drawer and table (no link without a safe URL)", () => {
    assert.equal(parseSafeJordanReportUrl(null), null);
    assert.equal(parseSafeJordanReportUrl(""), null);
    const href = parseSafeJordanReportUrl(TEAMS_URL);
    assert.equal(href, TEAMS_URL);
    assert.ok(href?.startsWith("https://"));
  });
});
