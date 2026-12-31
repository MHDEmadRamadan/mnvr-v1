// npm audit, with the known problems that cannot be fixed yet written down next to the reason.
// Fails on any other high or critical problem, and on an exception whose review date has passed.
import { spawnSync } from "node:child_process";
import { ROOT } from "./local-env.mjs";

const ACCEPTED = {
  "GHSA-2756-j7rr-9464": { until: "2027-03-31", why: "unzipper inside exceljs: only used to read files from disk; the app only writes Excel files, in the browser" },
  "GHSA-4r6h-8v6p-xvw6": { until: "2027-03-31", why: "xlsx: only the unit tests use it, to compare files they made themselves" },
  "GHSA-5pgg-2g8v-p4x9": { until: "2027-03-31", why: "xlsx: only the unit tests use it, to compare files they made themselves" },
};

const r = spawnSync("npm audit --json", { cwd: ROOT, encoding: "utf8", shell: true, maxBuffer: 50e6 });
let report;
try { report = JSON.parse(r.stdout); } catch { report = {}; }
if (!report.vulnerabilities) { console.error("npm audit gave no answer (no network?)", report.error ?? ""); process.exit(2); }

const today = new Date().toISOString().slice(0, 10), found = new Map();
for (const v of Object.values(report.vulnerabilities)) for (const a of v.via) if (typeof a === "object") found.set(a.url.split("/").pop(), a);
let bad = 0;
for (const [id, a] of found) {
  const ok = ACCEPTED[id], serious = ["high", "critical"].includes(a.severity);
  const state = !serious ? "NOTE" : ok && ok.until >= today ? "KNOWN" : "FAIL";
  if (state === "FAIL") bad++;
  console.log(`${state.padEnd(5)} ${a.severity.padEnd(8)} ${a.name}  ${a.title}  ${id}${ok ? `\n      ${ok.why}. Review by ${ok.until}.` : ""}`);
}
for (const id of Object.keys(ACCEPTED)) if (!found.has(id)) console.log(`NOTE  ${id} is no longer reported; remove it from the list`);
process.exit(bad ? 1 : 0);
