import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildJiraTicketUrl,
  formatJiraTicketDisplay,
  getJiraBaseUrl,
  isValidJiraTicketInput,
  normalizeJiraTicketId,
  parseJiraTicketId,
} from "@/lib/jira-ticket";

describe("jira-ticket utility", () => {
  it("parses numeric ticket id", () => {
    assert.equal(parseJiraTicketId("25465"), "25465");
    assert.equal(normalizeJiraTicketId("25465"), "25465");
  });

  it("parses project key IHD-25465", () => {
    assert.equal(parseJiraTicketId("IHD-25465"), "25465");
    assert.equal(parseJiraTicketId("ihd-99"), "99");
  });

  it("parses full Jira browse URL", () => {
    assert.equal(
      parseJiraTicketId("https://acacus.atlassian.net/browse/IHD-25465"),
      "25465",
    );
    assert.equal(
      parseJiraTicketId("https://example.atlassian.net/jira/browse/IHD-123?focusedCommentId=1"),
      "123",
    );
  });

  it("rejects unsupported formats", () => {
    assert.equal(parseJiraTicketId("INC-1234"), null);
    assert.equal(parseJiraTicketId("not-a-ticket"), null);
    assert.equal(isValidJiraTicketInput("INC-1234"), false);
  });

  it("allows empty input", () => {
    assert.equal(parseJiraTicketId(""), null);
    assert.equal(parseJiraTicketId("   "), null);
    assert.equal(isValidJiraTicketInput(""), true);
    assert.equal(normalizeJiraTicketId(""), "");
  });

  it("formatJiraTicketDisplay returns numeric id only", () => {
    assert.equal(formatJiraTicketDisplay("IHD-25465"), "25465");
    assert.equal(
      formatJiraTicketDisplay("https://acacus.atlassian.net/browse/IHD-25465"),
      "25465",
    );
  });

  it("buildJiraTicketUrl uses env base URL", () => {
    const prev = process.env.NEXT_PUBLIC_JIRA_BASE_URL;
    process.env.NEXT_PUBLIC_JIRA_BASE_URL = "https://acacus.atlassian.net/browse/IHD-";
    try {
      assert.equal(getJiraBaseUrl(), "https://acacus.atlassian.net/browse/IHD-");
      assert.equal(buildJiraTicketUrl("25465"), "https://acacus.atlassian.net/browse/IHD-25465");
      assert.equal(buildJiraTicketUrl("IHD-25465"), "https://acacus.atlassian.net/browse/IHD-25465");
      assert.equal(buildJiraTicketUrl(""), null);
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_JIRA_BASE_URL;
      else process.env.NEXT_PUBLIC_JIRA_BASE_URL = prev;
    }
  });

  it("buildJiraTicketUrl returns null when base URL is missing", () => {
    const prev = process.env.NEXT_PUBLIC_JIRA_BASE_URL;
    delete process.env.NEXT_PUBLIC_JIRA_BASE_URL;
    try {
      assert.equal(getJiraBaseUrl(), null);
      assert.equal(buildJiraTicketUrl("25465"), null);
    } finally {
      if (prev !== undefined) process.env.NEXT_PUBLIC_JIRA_BASE_URL = prev;
    }
  });
});
