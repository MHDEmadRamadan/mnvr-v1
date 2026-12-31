import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { previewProblems } from "../../scripts/tooling/check-deploy-env.mjs";

const TEST = "lrtwncgxqtblagfttqgo";
const jwt = (ref: string, role = "service_role") => `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ ref, role })).toString("base64url")}.x`;
const good = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${TEST}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt(TEST, "anon"),
  SUPABASE_SERVICE_ROLE_KEY: jwt(TEST),
};
const refuse = async () => false;

describe("preview build check", () => {
  it("accepts Test settings, with or without the service-role key", async () => {
    assert.deepEqual(await previewProblems(good, refuse), []);
    assert.deepEqual(await previewProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: "" }, refuse), []);
  });

  it("stops a preview that has another project's service-role key", async () => {
    const problems = await previewProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt("another") }, refuse);
    assert.deepEqual(problems, ["SUPABASE_SERVICE_ROLE_KEY does not belong to the Test project"]);
  });

  it("stops another address, a lookalike address and a missing public key", async () => {
    for (const url of ["https://another.supabase.co", `https://${TEST}.supabase.co.example.com`, `http://${TEST}.supabase.co`, "", undefined]) {
      assert.equal((await previewProblems({ ...good, NEXT_PUBLIC_SUPABASE_URL: url }, refuse)).length, 1);
    }
    assert.equal((await previewProblems({ ...good, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined }, refuse)).length, 1);
  });

  it("stops a secret key in the place of the public key", async () => {
    for (const key of [jwt(TEST), "sb_secret_invented"]) {
      const problems = await previewProblems({ ...good, NEXT_PUBLIC_SUPABASE_ANON_KEY: key }, async () => true);
      assert.deepEqual(problems, ["NEXT_PUBLIC_SUPABASE_ANON_KEY is not a public key"]);
    }
  });

  it("asks only the Test project about new-style keys", async () => {
    const asked: string[] = [];
    const probe = async (origin: string) => { asked.push(origin); return false; };
    const env = { ...good, NEXT_PUBLIC_SUPABASE_URL: "https://another.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_invented" };
    assert.equal((await previewProblems(env, probe)).length, 2);
    assert.deepEqual(asked, [`https://${TEST}.supabase.co`]);
    assert.deepEqual(await previewProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_invented" }, async () => true), []);
  });
});
