// Runs before every build (npm "prebuild"). On a Vercel preview it stops the build unless every Supabase
// setting belongs to the Test project. Elsewhere it does nothing. It never prints a key.
import { pathToFileURL } from "node:url";

const TEST_REF = "lrtwncgxqtblagfttqgo";

function claims(key) {
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8")) ?? {};
  } catch {
    return {};
  }
}

/** Returns the problems, in words. `probe` asks the Test project if it accepts a key that doesn't name its project. */
export async function previewProblems(env, probe) {
  const testHost = `${TEST_REF}.supabase.co`;
  const problems = [];
  let url = null;
  try {
    url = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  } catch {}
  if (url?.protocol !== "https:" || url.host !== testHost) problems.push("NEXT_PUBLIC_SUPABASE_URL is not the Test project");

  for (const name of ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const key = env[name]?.trim();
    if (!key) {
      // Without the service-role key only the Users page stops working, which is safe.
      if (name === "NEXT_PUBLIC_SUPABASE_ANON_KEY") problems.push(`${name} is missing`);
      continue;
    }
    // The public key is built into the browser code, so a secret key must never be in its place.
    if (name === "NEXT_PUBLIC_SUPABASE_ANON_KEY" && (key.startsWith("sb_secret_") || (key.startsWith("eyJ") && claims(key).role !== "anon"))) {
      problems.push(`${name} is not a public key`);
      continue;
    }
    // Only "eyJ" keys name their project. Others are sent to the Test project alone, which refuses another project's key.
    const ok = key.startsWith("eyJ") ? claims(key).ref === TEST_REF : await probe(`https://${testHost}`, key);
    if (!ok) problems.push(`${name} does not belong to the Test project`);
  }
  return problems;
}

async function acceptedByTest(origin, key) {
  try {
    const r = await fetch(`${origin}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(15_000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function main() {
  const problems = await previewProblems(process.env, acceptedByTest);
  if (problems.length) {
    console.error(`This preview would not use the Test database, so the build stops:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  const has = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ? "present and belongs to Test" : "not set";
  console.log(`Preview settings checked: the address and public key belong to the Test project; the service-role key is ${has}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && process.env.VERCEL_ENV === "preview") void main();
