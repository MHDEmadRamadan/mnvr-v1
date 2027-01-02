import assert from "node:assert/strict";
import { test } from "node:test";
import { checkHealth } from "@/lib/monitoring/health";

const settings = { url: "http://supabase.invalid", anonKey: "public", adminConfigured: true };

/** Answers like Supabase does. The defaults are a healthy project whose tables are closed to visitors. */
function supabase({ rest = Response.json({ code: "42501" }, { status: 401 }), auth = new Response("{}") }: { rest?: Response | Error; auth?: Response | Error } = {}): typeof fetch {
  return async (input) => {
    const answer = String(input).includes("/rest/") ? rest : auth;
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

test("is ok when the database refuses visitors or answers them", async () => {
  assert.equal((await checkHealth(settings, supabase())).status, "ok");
  assert.equal((await checkHealth(settings, supabase({ rest: Response.json([]) }))).status, "ok");
});

test("is down when the database or sign-in does not answer properly", async () => {
  const problems = [
    { rest: new Error("timeout") },
    { rest: Response.json({ code: "PGRST002" }, { status: 503 }) },
    { rest: Response.json({ message: "Invalid API key" }, { status: 401 }) },
    { rest: new Response("<html>", { status: 502 }) },
    { auth: new Error("timeout") },
    { auth: new Response("", { status: 500 }) },
  ];
  for (const problem of problems) assert.equal((await checkHealth(settings, supabase(problem))).status, "down", JSON.stringify(problem));
});

test("is degraded, not down, when only user management is not configured", async () => {
  const health = await checkHealth({ ...settings, adminConfigured: false }, supabase());
  assert.deepEqual(health, { status: "degraded", checks: { database: "ok", signIn: "ok", userManagement: "failed" } });
});

test("a missing address means down, without an exception", async () => {
  assert.equal((await checkHealth({ ...settings, url: "" })).status, "down");
});
