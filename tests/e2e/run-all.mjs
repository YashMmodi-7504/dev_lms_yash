// Runs the browser test scripts one after another and prints one line per script.
//   node tests/e2e/run-all.mjs                 the 13 mock scripts (needs the mock dev server, see README.md)
//   node tests/e2e/run-all.mjs --deploy        the same, then deploy-check (needs the three preview servers too)
//   node tests/e2e/run-all.mjs epic3 capstone  only the named scripts
// Each script's full log goes to tests/e2e/output/<name>.log. Exits with 1 if any script has a failing check.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("./", import.meta.url));
const MOCK_SCRIPTS = [
  "demo-bugs", "solo-permission", "epic2", "followup", "courses-batches", "users-import", "epic3",
  "admin-dashboard", "assessments", "browse-and-tests", "capstone", "certification", "return-to",
];
const args = process.argv.slice(2);
const named = args.filter((a) => !a.startsWith("--"));
const scripts = named.length ? named : [...MOCK_SCRIPTS, ...(args.includes("--deploy") ? ["deploy-check"] : [])];

mkdirSync(`${DIR}output`, { recursive: true });
let failed = 0;
let total = 0;
for (const name of scripts) {
  const started = Date.now();
  const run = spawnSync(process.execPath, [`${DIR}${name}.mjs`], { cwd: DIR, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const log = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  writeFileSync(`${DIR}output/${name}.log`, log);
  const pass = (log.match(/^PASS/gm) ?? []).length;
  const fail = (log.match(/^FAIL/gm) ?? []).length;
  total += pass + fail;
  const bad = fail > 0 || run.status !== 0;
  if (bad) failed += 1;
  const secs = Math.round((Date.now() - started) / 1000);
  process.stdout.write(`${bad ? "FAIL" : "ok  "} ${name}: ${pass} passed, ${fail} failed, exit ${run.status}, ${secs}s\n`);
}
process.stdout.write(`\n${scripts.length - failed}/${scripts.length} scripts passed (${total} checks). Logs: tests/e2e/output/\n`);
process.exit(failed ? 1 : 0);
