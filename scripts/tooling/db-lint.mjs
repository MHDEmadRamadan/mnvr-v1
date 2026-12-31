// Asks the LOCAL database to check every function (wrong column names, types, missing tables) and runs Supabase's
// own security advisor. Fails on anything that is not listed here as looked at and fine.
import { supabase } from "./local-env.mjs";

const FINE = [
  // The function creates this temporary table itself just before it reads it, which the checker cannot see.
  ["public.purge_recycle_bin_issues", 'relation "_maint_del_targets" does not exist'],
  // Visits V2, already applied on Test. A declared variable that is never used, and an empty list written as '{}'.
  // Neither changes what the function does. Clean them up in the next migration that replaces these functions.
  ["public.create_visit", 'unused variable "r"'],
  ["public.soft_delete_visits", "target type is different type than source type"],
  ["public.restore_visits", "target type is different type than source type"],
];
// Signed-in users are meant to call these functions; each one checks the caller's role itself (tests: scripts/security).
const FINE_ADVICE = ["authenticated_security_definer_function_executable"];

const json = (args) => { const t = supabase([...args, "-o", "json"]); const a = t.search(/[[{]/); return a < 0 ? [] : JSON.parse(t.slice(a, Math.max(t.lastIndexOf("]"), t.lastIndexOf("}")) + 1)); };
let bad = 0;
const functions = json(["db", "lint", "--schema", "public", "--level", "warning"]);
for (const f of Array.isArray(functions) ? functions : functions.results ?? []) {
  for (const i of f.issues) {
    const fine = FINE.some(([name, message]) => name === f.function && message === i.message);
    if (!fine) bad++;
    console.log(`${fine ? "KNOWN" : "FAIL "} ${f.function}: ${i.message}`);
  }
}
const advice = json(["db", "advisors", "--type", "security", "--level", "warn"]);
for (const a of Array.isArray(advice) ? advice : advice.results ?? []) {
  const fine = FINE_ADVICE.includes(a.name);
  if (!fine) bad++;
  console.log(`${fine ? "KNOWN" : "FAIL "} ${a.detail}`);
}
console.log(`Function and security advice check: ${bad} new problem(s)`);
process.exit(bad ? 1 : 0);
