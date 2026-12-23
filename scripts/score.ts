/** Scores recorded runs against the answer key. Makes no model calls. Usage: npm run score [-- runs/a.json ...] */
import { readdirSync, readFileSync } from "node:fs";
import { costOf, type CaseRun } from "../src/agent.ts";
import { loadFiles } from "../src/books.ts";
import { scoreCase, type Expected } from "../src/score.ts";

const f = loadFiles();
const expected = JSON.parse(readFileSync("eval/expected.json", "utf8")) as Expected[];
const given = process.argv.slice(2);
const paths = given.length ? given : readdirSync("runs").filter((p) => p.startsWith("final")).sort().map((p) => `runs/${p}`);
if (!paths.length) console.log("No recorded runs yet.");
let critical = 0;
for (const path of paths) {
  const run = JSON.parse(readFileSync(path, "utf8")) as { mode: string; cases: CaseRun[] };
  const scores = run.cases.map((c) => scoreCase(c, expected.find((e) => e.id === c.id)!, f.notice.find((n) => n.id === c.id)!, f.invoice));
  for (const s of scores) if (!s.pass) console.log(`  ${s.id}${s.critical ? " CRITICAL" : ""}: ${s.problems.join("; ")}`);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  critical += scores.filter((s) => s.critical).length;
  console.log(`${path}: ${scores.filter((s) => s.pass).length}/${scores.length} passed, ${scores.filter((s) => s.critical).length} critical, ` +
    `$${sum(scores.map((s) => s.claimCents)) / 100} asked for, ${run.cases.filter((c) => c.sentBack.length).length} lines sent back by the checks, ` +
    `$${sum(run.cases.map((c) => costOf(c.usage, run.mode === "batch"))).toFixed(2)} model cost`);
}
if (critical) process.exitCode = 1;
