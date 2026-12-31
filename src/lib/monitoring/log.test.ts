import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLog, requestId } from "@/lib/monitoring/log";

test("a log line is one line of JSON without personal values", () => {
  const line = formatLog("error", "users.list", { message: "Device 356938035643809\nfailed", imei: 356938035643809, durationMs: 1200 });
  assert.ok(!line.includes("\n") && !line.includes("356938035643809"), line);
  const parsed = JSON.parse(line);
  assert.deepEqual([parsed.level, parsed.event, parsed.durationMs, parsed.imei], ["error", "users.list", 1200, "[number]"]);
  assert.ok(!Number.isNaN(Date.parse(parsed.time)));
});

test("a database code stays readable, anything else in its place does not", () => {
  assert.equal(JSON.parse(formatLog("error", "x", { code: "57014" })).code, "57014");
  assert.equal(JSON.parse(formatLog("error", "x", { code: "356938035643809" })).code, undefined);
});

test("a field cannot replace the event, level or time", () => {
  assert.equal(JSON.parse(formatLog("error", "real", { event: "fake", level: "info" })).event, "real");
});

test("a request id is kept only in Vercel's own form", () => {
  const withId = (id: string) => requestId(new Request("https://example.invalid", { headers: { "x-vercel-id": id } }));
  assert.equal(withId("fra1::iad1::abcde-1609459200000-0a1b2c3d4e5f"), "fra1::iad1::abcde-1609459200000-0a1b2c3d4e5f");
  assert.equal(withId("test.person@example.invalid"), undefined);
  assert.equal(requestId(undefined), undefined);
});
