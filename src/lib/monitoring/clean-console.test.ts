import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { cleanConsoleErrors } from "@/lib/monitoring/clean-console";

const IMEI = "356938035643809";

function printed(...values: unknown[]): string {
  const lines: string[] = [];
  const target = { error: (...all: unknown[]) => void lines.push(all.map((v) => (typeof v === "string" ? v : inspect(v))).join(" ")), warn() {} };
  cleanConsoleErrors(target);
  target.error(...values);
  return lines.join("\n");
}

test("errors printed by Next.js or a library lose personal values but keep the stack", () => {
  const cause = Object.assign(new Error(`inner ${IMEI}`), { code: "23505", details: `Key (imei)=(${IMEI})` });
  const text = printed("⨯", new Error(`Device ${IMEI} of test.person@example.invalid\nsecond line ${IMEI}`, { cause }));
  assert.ok(!text.includes(IMEI) && !text.includes("example.invalid"), text);
  assert.match(text, /^⨯ Error: Device \[number\] of \[email\]/);
  assert.match(text, /clean-console\.test\.ts:\d+/);
  assert.match(text, /Caused by Error: inner \[number\] \(23505\)/);
});

test("plain error objects are cleaned, other values are left alone", () => {
  assert.equal(printed({ message: `Device ${IMEI}`, details: IMEI, code: "42501" }), "Error: Device [number] (42501)");
  assert.equal(printed("plain text", 5), "plain text 5");
});

test("an error that is its own cause ends", () => {
  const error = new Error("loop");
  error.cause = error;
  assert.ok(printed(error).split("Caused by").length <= 4);
});
