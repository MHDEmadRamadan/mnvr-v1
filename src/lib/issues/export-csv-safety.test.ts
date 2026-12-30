import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeCsvField } from "@/lib/issues/export-pipeline";

test("text that Excel would run as a formula is exported as text", () => {
  assert.equal(escapeCsvField("=1+1"), "'=1+1");
  assert.equal(escapeCsvField("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(escapeCsvField("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvField('=HYPERLINK("x","y")'), `"'=HYPERLINK(""x"",""y"")"`);
});

test("ordinary values, numbers and a lone dash stay as they are", () => {
  for (const v of ["TEST-VEH-1", "-", "-12.5", "+971 50 123", "Not recorded"]) assert.equal(escapeCsvField(v), v);
  assert.equal(escapeCsvField(-4), "-4");
});
