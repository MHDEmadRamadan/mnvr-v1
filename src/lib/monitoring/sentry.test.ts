import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import type { ErrorEvent } from "@sentry/core";

const IMEI = "356938035643809";
const EMAIL = "test.person@example.invalid";

test("the bytes sent to Sentry hold the error and nothing personal", async (t) => {
  process.env.APP_ENVIRONMENT = "preview";
  process.env.NEXT_PUBLIC_SENTRY_DSN = "https://public@sentry.invalid/1";
  const bodies: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    bodies.push(typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body as Uint8Array));
    return new Response("{}");
  });
  const { sendFromServer } = await import("@/lib/monitoring/sentry-server");

  const error = new Error(`Device ${IMEI} of ${EMAIL} failed`, { cause: new Error(`inner ${IMEI}`) });
  Object.assign(error, { payload: { imei: IMEI } });
  await sendFromServer(error, { event: "users.list", code: "42501", imei: IMEI });
  // Databases also throw plain objects.
  await sendFromServer({ message: `Key (imei)=(${IMEI})`, details: EMAIL }, { event: "plain-object" });

  assert.equal(bodies.length, 2);
  const [first] = bodies;
  assert.match(first, /users\.list/);
  assert.match(first, /42501/);
  assert.match(first, /Device \[number\] of \[email\] failed/);
  assert.match(first, /sentry\.test\.ts/, "the stack trace is there");
  for (const body of bodies) {
    assert.ok(!body.includes(IMEI) && !body.includes(EMAIL), body);
    assert.match(body, /"settings":\{"infer_ip":"never"\}/, "Sentry is told not to record the sender's IP address");
    for (const line of body.split("\n").filter(Boolean)) assert.ok(!/"(user|request|breadcrumbs|extra|contexts|server_name|modules)":/.test(line), line);
  }
});

test("reports are rebuilt from a short list, limited in number, and skip browser extensions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const { sentryOptions } = await import("@/lib/monitoring/sentry-options");
  const full = {
    type: undefined,
    event_id: "a",
    user: { email: EMAIL, ip_address: "192.0.2.1" },
    request: { url: `https://x.invalid/issues?search=${IMEI}`, headers: { cookie: "c" } },
    breadcrumbs: [{ message: IMEI }],
    extra: { IMEI },
    contexts: { state: { IMEI } },
    tags: { event: "browser.page", person: EMAIL },
    exception: {
      values: [{ type: "Error", value: IMEI, stacktrace: { frames: [{ filename: `https://x.invalid/issues?search=${IMEI}`, function: "save", lineno: 3, vars: { IMEI }, context_line: IMEI }] } }],
    },
  } as unknown as ErrorEvent;

  const { beforeSend } = sentryOptions();
  const sent = beforeSend(full)!;
  const text = JSON.stringify(sent);
  for (const value of [IMEI, EMAIL, "192.0.2.1", "cookie"]) assert.ok(!text.includes(value), text);
  assert.deepEqual(sent.tags, { event: "browser.page" });
  assert.equal(sent.exception?.values?.[0].stacktrace?.frames?.[0].filename, "https://x.invalid/issues");

  const extension = { type: undefined, exception: { values: [{ stacktrace: { frames: [{ filename: "chrome-extension://abc/x.js" }] } }] } } as ErrorEvent;
  assert.equal(beforeSend(extension), null);
  for (let i = 0; i < 19; i++) assert.ok(beforeSend(full));
  assert.equal(beforeSend(full), null, "the 21st report within an hour is dropped");
  t.mock.timers.tick(3_600_001);
  assert.ok(beforeSend(full), "an hour later reports are sent again");
});

test("only a preview has an address to send to, even when the variable is set everywhere", () => {
  const dsnIn = (environment: string) =>
    execFileSync(process.execPath, ["--import", "tsx", "-e", 'import("./src/lib/monitoring/sentry-options.ts").then((m) => console.log(JSON.stringify((m.SENTRY_DSN ?? m.default.SENTRY_DSN))))'], {
      encoding: "utf8",
      env: { ...process.env, NODE_V8_COVERAGE: "", APP_ENVIRONMENT: environment, NEXT_PUBLIC_SENTRY_DSN: "https://public@sentry.invalid/1" },
    }).trim();
  assert.equal(dsnIn("preview"), '"https://public@sentry.invalid/1"');
  for (const environment of ["production", "development", "local", ""]) assert.equal(dsnIn(environment), '""', environment);
});
