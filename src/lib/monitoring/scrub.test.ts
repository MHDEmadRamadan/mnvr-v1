import assert from "node:assert/strict";
import { test } from "node:test";
import { errorCode, scrubText, withoutQuery } from "@/lib/monitoring/scrub";

// Every value here is invented.
const SECRETS = {
  imei: "356938035643809",
  "imei with spaces": "35 693803 564380 9",
  "imei in Arabic digits": "٣٥٦٩٣٨٠٣٥٦٤٣٨٠٩",
  sim: "8996277000000012345",
  phone: "+962 79 555 1234",
  "phone in brackets": "(079) 555-1234",
  "phone with wide spaces": "79  555  1234",
  "imei with underscores": "356_938_035_643_809",
  "vehicle number": "12-34567",
  email: "test.person@example.invalid",
  "encoded email": "test.person%40example.invalid",
  id: "3f2b8c1e-9a4d-4c7b-8e21-0d5f6a7b8c9d",
  "session token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl",
  "service key": "sb_secret_abcDEF123_456",
  "sentry token": "sntrys_abcDEF123==",
};

for (const [name, value] of Object.entries(SECRETS)) {
  test(`removes: ${name}`, () => {
    for (const text of [value, `Device ${value} failed`, `{"field":"${value}"}`, `/issues?search=${value}`, `Bearer ${value}`]) {
      assert.ok(!scrubText(text).includes(value), scrubText(text));
    }
  });
}

test("removes stored values that PostgreSQL quotes, also when they hold brackets or names", () => {
  const conflict = scrubText("duplicate key value: Key (full_name)=(Sample (Test) Person) already exists.");
  assert.ok(!/Sample|Test|Person/.test(conflict), conflict);
  assert.match(conflict, /duplicate key value: Key \(full_name\)/);
  assert.ok(!scrubText(`Key (full_name)=(Sample ${"x".repeat(3000)}`).includes("Sample"), "also when the end was cut off");
  assert.equal(scrubText("Failing row contains (1, Sample Person, null)."), "Failing row contains ([removed])");
  assert.equal(scrubText('invalid input syntax for type uuid: "Sample Person"'), 'invalid input syntax for type uuid: "[removed]"');
});

test("removes the text that JavaScript repeats when it is not JSON", () => {
  let message = "";
  try { JSON.parse("Sample Person"); } catch (error) { message = scrubText((error as Error).message); }
  assert.equal(message, "Unexpected token");
});

test("removes passwords and the sign-in part and search part of addresses", () => {
  assert.ok(!scrubText("password=Hunter-two!").includes("Hunter"));
  assert.ok(!scrubText('{"password": "Two words"}').includes("words"));
  const address = scrubText("postgres://user:pass@db.example.invalid/x and https://a.example.invalid/issues?filters=Sample#part");
  assert.ok(!/user|pass|Sample|part/.test(address), address);
  assert.match(address, /a\.example\.invalid\/issues/);
});

test("keeps what is needed to understand an error", () => {
  for (const text of ['column "device_id" does not exist', "canceling statement due to statement timeout", "Request failed (500)"])
    assert.equal(scrubText(text), text);
  assert.equal(withoutQuery("https://a.example.invalid/_next/static/chunks/0a123456789.js?dpl=x"), "https://a.example.invalid/_next/static/chunks/0a123456789.js");
});

test("shortens long text quickly", () => {
  for (const text of ["a".repeat(1e6), "1".repeat(1e6), "a@".repeat(5e5), ")=(".repeat(3e5), "/".repeat(1e6)]) {
    const started = performance.now();
    assert.ok(scrubText(text).length <= 501);
    assert.ok(performance.now() - started < 200);
  }
});

test("only real database codes count as codes", () => {
  assert.equal(errorCode({ code: "42501" }), "42501");
  assert.equal(errorCode({ code: "PGRST202" }), "PGRST202");
  assert.equal(errorCode(new Error("wrapped", { cause: { code: "57014" } })), "57014");
  for (const code of [SECRETS.imei, "some text", 42501, undefined]) assert.equal(errorCode({ code }), undefined);
  assert.equal(errorCode(null), undefined);
});
