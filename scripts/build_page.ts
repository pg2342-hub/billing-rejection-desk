/** Builds docs/index.html and docs/app.js from the data and the recorded runs. The same inputs always give the same bytes. */
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { costOf, type CaseRun } from "../src/agent.ts";
import { loadFiles } from "../src/books.ts";
import { lineFor } from "../src/desk.ts";
import { dollars, hours } from "../src/evidence.ts";
import { scoreCase, type Expected } from "../src/score.ts";

const RUNS = ["final-live", "final-batch-1", "final-batch-2"];
const f = loadFiles();
const expected = JSON.parse(readFileSync("eval/expected.json", "utf8")) as Expected[];
const runs = RUNS.map((r) => `runs/${r}.json`).filter(existsSync).map((p) => JSON.parse(readFileSync(p, "utf8")) as { model: string; mode: string; date: string; cases: CaseRun[] });
if (runs.length !== RUNS.length) throw new Error("The page needs all three recorded final runs.");

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const live = runs[0]!;

const scores = runs.map((r) => new Map(r.cases.map((c) => [c.id, scoreCase(c, expected.find((e) => e.id === c.id)!, f.notice.find((n) => n.id === c.id)!, f.invoice)])));
const passed = scores.map((s) => [...s.values()].filter((x) => x.pass).length);
const critical = sum(scores.map((s) => [...s.values()].filter((x) => x.critical).length));
const sentBack = sum(runs.map((r) => sum(r.cases.map((c) => c.sentBack.length))));
const cut = sum(f.notice.map((n) => n.cutCents));
const worth = sum(expected.map((e) => e.claimCents));
const perLine = sum(live.cases.map((c) => costOf(c.usage, false))) / live.cases.length;
const total = scores.length * expected.length;

const days = new Set(f.notice.map((n) => lineFor(n, f.invoice).date));
const pageData = JSON.stringify({
  head: f.head, invoice: f.invoice, notice: f.notice, records: f.records.filter((r) => days.has(r.date)),
  proposals: Object.fromEntries(live.cases.map((c) => [c.id, c.proposal])),
}).replaceAll("<", "\\u003c");

const label = { fix: "Split", appeal: "Appeal", let_go: "Let go" } as Record<string, string>;
const caseRows = expected.map((e) => {
  const n = f.notice.find((x) => x.id === e.id)!;
  const line = f.invoice.find((l) => l.line === e.line)!;
  const marks = scores.map((s, i) => {
    const x = s.get(e.id)!;
    return `<i class="sq ${x.pass ? "p" : x.critical ? "c" : ""}" title="Run ${i + 1}: ${x.pass ? "right" : esc(x.problems.join("; "))}"></i>`;
  }).join("");
  const wrong = [...new Set(scores.flatMap((s) => s.get(e.id)!.problems))];
  return `<tr><td class="nw">${line.date}<br><span class="fine">${n.timekeeper}, ${hours(line.tenths)} h</span></td><td>${esc(e.tests)}${wrong.length ? `<br><span class="fine">Missed: ${esc(wrong.join("; "))}</span>` : ""}</td><td class="nw">${label[e.decision]}</td><td class="num">${dollars(e.claimCents)}<br><span class="fine">of ${dollars(n.cutCents)}</span></td><td class="nw" aria-label="${scores.filter((s) => s.get(e.id)!.pass).length} of ${scores.length} runs right">${marks}</td></tr>`;
}).join("\n");

const range = Math.min(...passed) === Math.max(...passed) ? `${passed[0]} of ${expected.length}` : `${Math.min(...passed)} to ${Math.max(...passed)} of ${expected.length}`;
const html = readFileSync("web/template.html", "utf8")
  .replace("/*STYLE*/", () => readFileSync("web/style.css", "utf8"))
  .replace("{{DATA}}", () => pageData)
  .replace("{{CASES}}", () => caseRows)
  .replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    const v: Record<string, string> = {
      RANGE: range, CRITICAL: critical === 0 ? "0" : String(critical), TOTAL: String(total), SENTBACK: `Across the three runs the checks sent back ${sentBack === 0 ? "no recommendations" : sentBack === 1 ? "one recommendation" : `${sentBack} recommendations`}. I wrote the records, the billing rules and the key, and the rules name most of the traps, so this shows the desk applies rules well on cases I thought of. Real files will be messier.`, WORTH: dollars(worth), CUT: dollars(cut),
      GONE: dollars(cut - worth), COST: `$${perLine.toFixed(2)}`, SECONDS: String(Math.round(median(live.cases.map((c) => c.seconds!)))),
      LINES: String(f.invoice.length), RECORDS: String(f.records.length), DATE: live.date, MODEL: "Claude Opus 5.6",
    };
    if (!(k in v)) throw new Error(`No value for ${k}.`);
    return v[k]!;
  });
mkdirSync("docs", { recursive: true });
writeFileSync("docs/index.html", html);
writeFileSync("docs/.nojekyll", "");
await build({ entryPoints: ["web/app.tsx"], outfile: "docs/app.js", bundle: true, minify: true, format: "iife", target: "es2022", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none", logLevel: "warning" });
console.log(`docs/index.html: right on ${passed.join(", ")} of ${expected.length}; ${critical} critical; ${sentBack} proposals sent back`);
