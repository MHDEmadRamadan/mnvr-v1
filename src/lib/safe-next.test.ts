import assert from "node:assert/strict";
import { test } from "node:test";
import { safeNextPath } from "@/lib/safe-next";

test("paths inside the app are kept", () => {
  assert.equal(safeNextPath("/admin/users"), "/admin/users");
  assert.equal(safeNextPath("/issues?issueType=PMM#top"), "/issues?issueType=PMM#top");
});

test("anything that could leave the app falls back to Issues", () => {
  for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/..//evil.example", "javascript:alert(1)", "/login"])
    assert.equal(safeNextPath(bad), "/issues", String(bad));
});
