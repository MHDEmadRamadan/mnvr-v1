// Checks the migration files themselves. Needs no database.
// The files in migrations-baseline.txt are already applied somewhere and stay as they are; every other one must follow every rule.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./local-env.mjs";

const BASELINE = new Set(readFileSync(path.join(ROOT, "scripts/tooling/migrations-baseline.txt"), "utf8").split("\n").filter(Boolean));
const dir = path.join(ROOT, "supabase/migrations"), undo = path.join(ROOT, "supabase/rollbacks");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const problems = [], notes = [], seen = new Map();

for (const file of files) {
  const version = file.match(/^(\d{14})_[a-z0-9_]+\.sql$/)?.[1];
  if (!version) { problems.push(`${file}: the name must be <14 digits>_<lower_case_name>.sql`); continue; }
  if (seen.has(version)) problems.push(`${file}: same version number as ${seen.get(version)}`);
  seen.set(version, file);
  const hasUndo = existsSync(path.join(undo, file.replace(/\.sql$/, ".rollback.sql")));
  if (!BASELINE.has(file)) {
    if (!hasUndo) problems.push(`${file}: no rollback file in supabase/rollbacks`);
    const text = readFileSync(path.join(dir, file), "utf8").replace(/--.*$/gm, "");
    if (/disable\s+row\s+level\s+security/i.test(text)) problems.push(`${file}: turns row level security off`);
    if (/grant\b[^;]*\bto\b[^;]*\b(anon|public)\b/i.test(text)) problems.push(`${file}: gives rights to visitors (anon or public)`);
  } else if (version >= "20261219000000" && !hasUndo) notes.push(`${file}: no rollback file (older than this check)`);
}

const fresh = files.filter((f) => !BASELINE.has(f)).map((f) => path.join(dir, f));
const all = process.argv.includes("--all") ? files.filter((f) => f.slice(0, 14) >= "20261219000000").map((f) => path.join(dir, f)) : fresh;
if (all.length) {
  const bin = path.join(ROOT, "node_modules/squawk-cli/js/bin/squawk");
  const r = spawnSync(process.execPath, [bin, "-c", path.join(ROOT, ".squawk.toml"), ...all], { stdio: "inherit" });
  if (r.status !== 0) problems.push("squawk reported unsafe statements (above)");
}

for (const n of notes) console.log(`NOTE  ${n}`);
for (const p of problems) console.log(`FAIL  ${p}`);
console.log(`${files.length} migrations, ${fresh.length} newer than the baseline, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
