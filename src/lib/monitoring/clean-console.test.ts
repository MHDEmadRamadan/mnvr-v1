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

test("plain error objects are cleaned, harmless values are left alone", () => {
  assert.equal(printed({ message: `Device ${IMEI}`, details: IMEI, code: "42501" }), "Error: Device [number] (42501)");
  assert.equal(printed("plain text", 5), "plain text 5");
});

test("causes that form a circle end", () => {
  const first = new Error("first");
  const second = new Error("second", { cause: first });
  first.cause = second;
  assert.ok(printed(first).split("Caused by").length <= 4);
});

test("a message that imitates a stack is cleaned", () => {
  for (const line of [`  at ${IMEI} a@b.co`, `  at ${IMEI} (a@b.co:1:2)`]) {
    const text = printed(new Error(`m\n${line}`), new Error(`m\n${line}`).stack);
    assert.ok(!text.includes(IMEI) && !text.includes("a@b.co"), text);
    assert.match(text, /clean-console\.test\.ts:\d+/);
  }
});

test("values inside objects, lists and texts are cleaned", () => {
  const text = printed("x", { error: new Error(`imei ${IMEI}`), list: [IMEI, Number(IMEI)], [IMEI]: 1 }, `again ${IMEI}`, Number(IMEI), new Map([[IMEI, IMEI]]));
  assert.ok(!text.includes(IMEI), text);
  assert.match(text, /imei \[number\]/);
});

test("the number shown to the browser, network codes and bundled errors stay readable", () => {
  assert.match(printed(Object.assign(new Error("m"), { digest: "1234567890" })), /^Error: m \(digest 1234567890\)/);
  assert.ok(!printed(Object.assign(new Error("m"), { digest: IMEI, code: `E${IMEI}` })).includes(IMEI));
  const refused = Object.assign(new Error(""), { code: "ECONNREFUSED" });
  assert.match(printed(new AggregateError([refused], "")), /One of: Error: {2}\(ECONNREFUSED\)/);
});

test("an object that cannot be read does not stop the caller and is not printed", () => {
  const broken = { get secret(): string { throw new Error(IMEI); } };
  assert.match(printed(broken), /^\[a log line was left out/);
});
