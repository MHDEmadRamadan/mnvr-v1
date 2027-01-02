import assert from "node:assert/strict";
import { test } from "node:test";
import { toUserMessage } from "@/lib/user-error";

test("connection, session, permission and timeout errors become plain advice", () => {
  assert.match(toUserMessage(new TypeError("Failed to fetch")), /Check your connection/);
  assert.match(toUserMessage(new Error("JWT expired")), /Sign in again/);
  assert.match(toUserMessage(new Error('new row violates row-level security policy for table "issues"')), /not allowed/);
  assert.match(toUserMessage(new Error("Request failed (500)")), /server had a problem/);
  assert.match(toUserMessage(new Error("canceling statement due to statement timeout")), /too long/);
});

test("messages written for people are kept word for word", () => {
  const text = "You can only edit maintenance records you created";
  assert.equal(toUserMessage(new Error(text)), text);
});

test("database internals are never shown", () => {
  for (const raw of ['column "x" does not exist', "Could not find the function in the schema cache", 'null value violates not-null constraint "a"'])
    assert.equal(toUserMessage(new Error(raw), "Save failed"), "Save failed");
  assert.equal(toUserMessage(undefined, "Save failed"), "Save failed");
});
