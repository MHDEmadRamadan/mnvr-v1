// Runs the SQL test files against the LOCAL database. Two of them undo their own writes by always ending
// with an error whose text carries the results, so the text decides here and not the exit code.
import { spawnSync } from "node:child_process";
import { localEnv, ROOT } from "./local-env.mjs";

const { DB_URL } = localEnv();
let failed = 0;
for (const file of ["schema-contract", "stage2-privilege-test", "access-hardening-test", "hosted-roles-test",
  "vc1-schema-test", "vc2-visit-rpc-test", "vc3-lifecycle-test", "vc3b-jordan-updates-test", "vc6-safeguards-test", "issue-lifecycle-test"]) {
  const r = spawnSync("psql", [DB_URL, "-X", "-At", "-v", "ON_ERROR_STOP=1", "-f", `scripts/security/${file}.sql`], { cwd: ROOT, encoding: "utf8" });
  const text = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const count = (word) => (text.match(new RegExp(`\\b${word}\\b(?=[\\s|])`, "g")) ?? []).length;
  const bad = count("FAIL"), good = count("PASS");
  const selfUndoing = /RESULTS failed=0/.test(text);
  const ok = bad === 0 && good > 0 && (r.status === 0 || selfUndoing);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${file}: ${good} passed, ${bad} failed`);
  if (!ok) console.log(text.trim() || String(r.error));
}
process.exit(failed ? 1 : 0);
