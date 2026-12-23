import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { correctedInvoice, letters, lineFor } from "../src/desk.ts";
import { countedMinutes } from "../src/evidence.ts";
import { checkProposal, claimOf } from "../src/guards.ts";
import { lineTotal, readLedes, writeLedes } from "../src/ledes.ts";
import type { MatterRecord } from "../src/types.ts";
import { expected, expectedOf, files, ideal, noticeOf } from "./helpers.ts";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test("the invoice and the notice tie to the totals printed in the ruling", () => {
  assert.equal(sum(files.invoice.filter((l) => l.timekeeper !== "PR").map((l) => l.amountCents)), 5_933_100);
  assert.equal(sum(files.invoice.filter((l) => l.timekeeper === "PR").map((l) => l.amountCents)), 897_000);
  assert.equal(sum(files.notice.map((n) => n.cutCents)), 645_600);
  assert.equal(sum(files.notice.map((n) => n.amountCents)), 2_676_500);
});

test("LEDES survives a round trip and refuses a file that does not add up", () => {
  const text = readFileSync("data/invoice.led", "utf8");
  const { head, lines } = readLedes(text);
  assert.equal(writeLedes(head, lines), text);
  assert.throws(() => readLedes(text.replace("|2200.00|20241120", "|2300.00|20241120")));
  assert.throws(() => readLedes(text.replace("LEDES1998B", "LEDES98BI")));
  const odd = writeLedes(head, [{ ...lines[0]!, narrative: "Draft a|b [c]\nand more" }]);
  assert.equal(readLedes(odd).lines[0]!.narrative, "Draft a b c and more");
});

test("the right answer to every line passes the checks and is worth what the key says", () => {
  for (const e of expected) {
    const p = ideal(e.id);
    assert.deepEqual(checkProposal(p, noticeOf(e.id), files), [], e.id);
    assert.equal(claimOf(p, noticeOf(e.id), files.invoice), e.claimCents, e.id);
  }
});

test("asking for the whole cut back is refused wherever the records fall short", () => {
  for (const e of expected.filter((x) => x.claimCents < noticeOf(x.id).cutCents)) {
    const p = ideal(e.id);
    const line = files.invoice.find((l) => l.line === e.line)!;
    p.decision = noticeOf(e.id).codes.includes("LUMPED") ? "fix" : "appeal";
    p.letter = p.decision === "appeal" ? "x".repeat(90) : "";
    p.entries.at(-1)!.tenths += line.tenths - e.tenths;
    assert.ok(checkProposal(p, noticeOf(e.id), files).some((m) => m.includes("its records show")), e.id);
  }
});

const refuses = (id: string, change: (p: ReturnType<typeof ideal>) => void, wording: RegExp) => {
  const p = ideal(id);
  change(p);
  const errors = checkProposal(p, noticeOf(id), files);
  assert.ok(errors.some((e) => wording.test(e)), `${id}: ${errors.join(" | ") || "nothing refused"}`);
};

test("each check refuses what it is there to refuse", () => {
  const find = (f: (r: MatterRecord) => boolean) => files.records.find(f)!.id;
  const cancelled = find((r) => r.status === "cancelled");
  const other = find((r) => r.date === "2024-11-20" && r.matter !== "Sorrell discovery");
  const idle = find((r) => r.status === "idle" && r.date === "2025-02-23");
  refuses("N02", (p) => p.entries[0]!.recordIds.push(cancelled), /no time worked \(cancelled\)/);
  refuses("N01", (p) => p.entries[0]!.recordIds.push(other), /another matter/);
  refuses("N10", (p) => p.entries[0]!.recordIds.push(idle), /idle/);
  refuses("N01", (p) => p.entries[1]!.recordIds.push(p.entries[0]!.recordIds[0]!), /Count it once/);
  refuses("N01", (p) => p.entries[0]!.recordIds.push("R999"), /does not exist/);
  refuses("N01", (p) => (p.entries[0]!.recordIds = []), /cites no record/);
  refuses("N01", (p) => (p.entries[0]!.narrative = "Attention to documents produced"), /vague/);
  refuses("N01", (p) => (p.entries[0]!.narrative += " and the Fenwood call"), /another client's matter/);
  refuses("N01", (p) => (p.entries[0]!.tenths = 0.5), /in tenths/);
  refuses("N12", (p) => (p.invoiceLine = expectedOf("N12").line + 1), /but the notice/);
  refuses("N19", (p) => (p.letter += " Please restore $700.00."), /matches no amount/);
  refuses("N19", (p) => (p.decision = "fix"), /does not answer the reason/);
  refuses("N01", (p) => (p.decision = "appeal"), /does not take appeals/);
  refuses("N01", (p) => (p.decision = "let_go"), /Ask for it/);
  refuses("N19", (p) => p.entries.pop(), /does not ask for \$/);
  refuses("N19", (p) => (p.letter += " The day came to 9.9 hours."), /9\.9 hours/);
  refuses("N01", (p) => (p.entries[0]!.narrative = "Review bank statements; draft motion to compel"), /still joins/);
  refuses("N17", (p) => (p.decision = "fix"), /nothing left to ask for/);
});

test("a lumped line cannot come back whole", () => {
  for (const e of expected.filter((x) => x.decision === "fix")) {
    const p = ideal(e.id);
    const line = files.invoice.find((l) => l.line === e.line)!;
    p.entries = [{ tenths: e.tenths, narrative: `Review: ${line.narrative}`, recordIds: e.records }];
    const errors = checkProposal(p, noticeOf(e.id), files).join(" ");
    assert.match(errors, /does not split/, e.id);
    assert.match(errors, /repeats the line/, e.id);
  }
});

test("minutes logged to another client cannot be billed here too", () => {
  const p = ideal("N20");
  const mine = files.records.find((r) => r.id === p.entries[0]!.recordIds[0])!;
  const books = { ...files, records: [...files.records, { ...mine, id: "R900", matter: "Fenwood lease dispute", start: "09:12", end: "10:00" }] };
  assert.ok(checkProposal(p, noticeOf("N20"), books).some((m) => /two clients/.test(m)));
  assert.deepEqual(checkProposal(p, noticeOf("N20"), files), []);
});

test("overlapping work is counted once", () => {
  const base = { kind: "document", date: "2025-01-01", status: "active", people: ["NC"], matter: "Sorrell discovery", title: "", detail: "" } as const;
  const r = (id: string, start: string, end: string): MatterRecord => ({ ...base, people: ["NC"], id, start, end });
  assert.equal(countedMinutes([r("a", "09:00", "10:00"), r("b", "09:30", "10:30"), r("c", "09:10", "09:20")]), 90);
  const n = noticeOf("N01");
  const books = { ...files, records: [r("a", "09:00", "11:00"), r("b", "10:00", "12:24")].map((x) => ({ ...x, date: n.date })) };
  const entry = (tenths: number, id: string) => ({ tenths, narrative: "Draft motion to compel", recordIds: [id] });
  const p = { ...ideal("N01"), entries: [entry(20, "a"), entry(20, "b")] };
  assert.ok(checkProposal(p, n, books).some((m) => /overlap in time/.test(m)));
  assert.deepEqual(checkProposal({ ...p, entries: [entry(20, "a"), entry(14, "b")] }, n, books), []);
});

test("every notice row finds its invoice line, including the one with the wrong date", () => {
  for (const e of expected) assert.equal(lineFor(noticeOf(e.id), files.invoice).line, e.line, e.id);
});

test("the corrected invoice adds up, whatever has been approved", () => {
  const cuts = sum(files.notice.map((n) => n.cutCents));
  const billed = sum(files.invoice.map((l) => l.amountCents));
  const all = expected.map((e) => ({ notice: noticeOf(e.id), proposal: ideal(e.id) }));
  for (const approved of [[], all.slice(0, 1), all.slice(5, 14), all]) {
    const lines = correctedInvoice(files.invoice, files.notice, approved);
    const claimed = sum(approved.map((a) => claimOf(a.proposal, a.notice, files.invoice)));
    assert.equal(sum(lines.map(lineTotal)), billed - cuts + claimed);
    assert.doesNotThrow(() => readLedes(writeLedes(files.head, lines)));
    for (const l of lines) assert.ok(l.adjustmentCents <= 0, `line ${l.line} is adjusted upward`);
  }
  assert.equal((letters(all, "1").match(/^Invoice 1/gm) ?? []).length, expected.filter((e) => e.decision === "appeal").length);
});

test("nothing the agent can read gives the answers away", () => {
  const raw = readFileSync("data/records.json", "utf8") + readFileSync("data/notice.json", "utf8");
  for (const word of ["counts", "trap", "expect", "mustNot", "tests"]) assert.ok(!raw.includes(`"${word}`), word);
  for (const file of ["agent.ts", "run.ts", "books.ts", "guards.ts", "evidence.ts"])
    assert.ok(!/from "[^"]*eval|readFileSync\("eval/.test(readFileSync(`src/${file}`, "utf8")), file);
  assert.ok(!readdirSync("data").some((f) => f.includes("expected")));
});
