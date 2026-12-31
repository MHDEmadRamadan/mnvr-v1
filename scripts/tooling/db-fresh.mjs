// Rebuilds the LOCAL database and proves the newest migrations also work on existing records:
//   1. apply every migration up to the last one before Phase 1, 2. load invented records through the app's
//   own functions, 3. apply the remaining migrations on top of those records.
// Refuses to wipe a local database that holds records this tooling did not create, unless --force is given.
import { execFileSync } from "node:child_process";
import { localEnv, ROOT, supabase } from "./local-env.mjs";

const BEFORE_PHASE_1 = "20261229110000"; // rules-test.mjs needs records that are older than Phase 1
const env = localEnv();
const sql = (q) => execFileSync("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-At", "-c", q], { encoding: "utf8" }).trim();

if (!process.argv.includes("--force") && sql("select to_regclass('public.device') is not null") === "t") {
  const foreign = Number(sql("select count(*) from public.device where imei !~ '^(TEST|P-I)-'"));
  if (foreign > 0) {
    console.error(`Stopped: the local database holds ${foreign} device(s) that are not test data. Use "npm run db:fresh -- --force" to erase them.`);
    process.exit(2);
  }
}

console.log(`Resetting the local database to ${BEFORE_PHASE_1}`);
supabase(["db", "reset", "--version", BEFORE_PHASE_1, "--yes"]);
execFileSync(process.execPath, ["scripts/step1/seed.mjs"], { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
console.log("Applying the remaining migrations on top of the existing records");
supabase(["migration", "up", "--yes"]);
// PostgREST keeps its own copy of the schema.
sql("notify pgrst, 'reload schema'");
console.log(`Done: ${sql("select count(*) from supabase_migrations.schema_migrations")} migrations applied, ${sql("select count(*) from issues")} records.`);
