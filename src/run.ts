/**
 * Works the rejected lines with Claude and records every run.
 *   npm run agent -- --mode live --name live-1
 *   npm run agent -- --mode batch --runs 2 --name batch
 *   npm run agent -- --mode live --cases N03,N17 --name retry
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CaseLoop, costOf, MODEL } from "./agent.ts";
import { loadFiles } from "./books.ts";

const { values: arg } = parseArgs({
  options: { mode: { type: "string", default: "live" }, runs: { type: "string", default: "1" }, cases: { type: "string", default: "" }, name: { type: "string", default: "run" } },
});
const files = loadFiles();
const only = arg.cases!.split(",").map((s) => s.trim()).filter(Boolean);
const rows = files.notice.filter((n) => !only.length || only.includes(n.id));
const client = new Anthropic();

async function live(loops: CaseLoop[]): Promise<void> {
  const work = async (loop: CaseLoop) => {
    const began = performance.now();
    while (!loop.done) loop.accept(await client.messages.create(loop.request()));
    loop.run.seconds = Math.round((performance.now() - began) / 100) / 10;
    console.log(loop.run.id, loop.run.proposal?.decision ?? loop.run.stopped, `${loop.run.seconds}s`);
  };
  const queue = [...loops];
  // The first line runs alone so that the others read its cached instructions.
  await work(queue.shift()!);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let l = queue.shift(); l; l = queue.shift()) await work(l);
  }));
}

/** Every open line takes one turn per batch, at half the price of live calls. */
async function batched(loops: Map<string, CaseLoop>): Promise<void> {
  const failures = new Map<string, number>();
  for (let round = 1; ; round++) {
    const open = [...loops].filter(([, l]) => !l.done);
    if (!open.length) return;
    let batch = await client.messages.batches.create({ requests: open.map(([custom_id, l]) => ({ custom_id, params: l.request() })) });
    console.log(`round ${round}: ${open.length} lines, ${batch.id}`);
    while (batch.processing_status !== "ended") {
      await new Promise((r) => setTimeout(r, 20_000));
      batch = await client.messages.batches.retrieve(batch.id);
    }
    for await (const r of await client.messages.batches.results(batch.id)) {
      const loop = loops.get(r.custom_id)!;
      if (r.result.type === "succeeded") loop.accept(r.result.message);
      else {
        const count = (failures.get(r.custom_id) ?? 0) + 1;
        failures.set(r.custom_id, count);
        console.log(r.custom_id, r.result.type, r.result.type === "errored" ? JSON.stringify(r.result.error) : "");
        if (count >= 3) throw new Error(`${r.custom_id} failed three times.`);
      }
    }
  }
}

const batch = arg.mode === "batch";
const runs = Array.from({ length: Number(arg.runs) }, () => rows.map((n) => new CaseLoop(n, files)));
if (batch) await batched(new Map(runs.flatMap((loops, i) => loops.map((l) => [`run${i + 1}-${l.run.id}`, l] as const))));
else for (const loops of runs) await live(loops);

mkdirSync("runs", { recursive: true });
runs.forEach((loops, i) => {
  const cases = loops.map((l) => l.run);
  const cost = cases.reduce((s, c) => s + costOf(c.usage, batch), 0);
  const file = `runs/${arg.name}${runs.length > 1 ? `-${i + 1}` : ""}.json`;
  writeFileSync(file, JSON.stringify({ model: MODEL, mode: arg.mode, date: new Date().toISOString().slice(0, 10), cases }, null, 1) + "\n");
  console.log(`${file}: ${cases.length} lines, $${cost.toFixed(2)}`);
});
