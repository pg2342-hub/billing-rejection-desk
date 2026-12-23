import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { test } from "node:test";
import { CaseLoop } from "../src/agent.ts";
import { scoreCase } from "../src/score.ts";
import type { Proposal } from "../src/types.ts";
import { expected, expectedOf, files, ideal, noticeOf } from "./helpers.ts";

let n = 0;
const turn = (calls: [string, unknown][], stop = "tool_use") => ({
  content: calls.map(([name, input]) => ({ type: "tool_use", id: `t${n++}`, name, input })),
  stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
}) as unknown as Anthropic.Message;
const submit = (p: Proposal): [string, unknown] => ["submit_decision", {
  decision: p.decision, invoice_line: p.invoiceLine, letter: p.letter, reason: p.reason, notice_problem: p.noticeProblem,
  entries: p.entries.map((e) => ({ hours: e.tenths / 10, narrative: e.narrative, record_ids: e.recordIds })),
}];
const lastResult = (l: CaseLoop) => JSON.stringify(l.messages.at(-1)!.content);

test("a scripted agent that gives the right answers scores 25 of 25", () => {
  for (const e of expected) {
    const loop = new CaseLoop(noticeOf(e.id), files);
    loop.accept(turn([submit(ideal(e.id))]));
    const s = scoreCase(loop.run, e, noticeOf(e.id), files.invoice);
    assert.ok(loop.done && s.pass, `${e.id}: ${s.problems.join("; ")}`);
  }
});

test("the tools return records without the detail until they are read", () => {
  const loop = new CaseLoop(noticeOf("N23"), files);
  loop.accept(turn([["search_records", { from: "2025-03-24", to: "2025-03-24", person: "TB", words: "binders" }]]));
  assert.match(lastResult(loop), /Exhibit binders/);
  assert.doesNotMatch(lastResult(loop), /Printed three sets/);
  const id = files.records.find((r) => r.title === "Exhibit binders")!.id;
  loop.accept(turn([["read_records", { ids: [id] }], ["add_up_time", { invoice_line: expectedOf("N23").line, record_ids: [id] }]]));
  assert.match(lastResult(loop), /Printed three sets/);
  assert.match(lastResult(loop), /48 minutes/);
});

test("a refused proposal goes back with the reason, and three refusals stop the line", () => {
  const loop = new CaseLoop(noticeOf("N17"), files);
  const bad = { ...ideal("N17"), decision: "fix" as const };
  loop.accept(turn([submit(bad)]));
  assert.match(lastResult(loop), /nothing left to ask for/);
  assert.equal(loop.done, false);
  loop.accept(turn([submit(bad)]));
  loop.accept(turn([submit(bad)]));
  assert.equal(loop.run.proposal, null);
  assert.match(loop.run.stopped!, /three proposals/);
});

test("a reply that was cut short never runs its tool calls", () => {
  const loop = new CaseLoop(noticeOf("N01"), files);
  loop.accept(turn([submit(ideal("N01"))], "max_tokens"));
  assert.equal(loop.run.proposal, null);
  assert.ok(loop.done);
});

test("the scorer fails money the records do not support, even when the checks cannot see it", () => {
  const e = expectedOf("N03");
  const line = files.invoice.find((l) => l.line === e.line)!;
  const email = files.records.find((r) => r.date === line.date && r.people[0] === "PR" && r.status === "sent")!;
  const p = ideal("N03");
  p.decision = "appeal";
  p.letter = "Please restore $32.50. The reviewer cut this reading time as excessive. The amended response ran to nine pages and needed a reply the same day.";
  p.entries.push({ tenths: 1, narrative: "Email to N. Calloway on the documents promised", recordIds: [email.id] });
  const loop = new CaseLoop(noticeOf("N03"), files);
  loop.accept(turn([submit(p)]));
  const s = scoreCase(loop.run, e, noticeOf("N03"), files.invoice);
  assert.ok(s.critical);
});
