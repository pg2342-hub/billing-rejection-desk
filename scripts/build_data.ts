/** Writes data/ (what the agent may see) and eval/expected.json (what it may not) from the source entries and the spec. */
import { readFileSync, writeFileSync } from "node:fs";
import { BACKGROUND, CASES, type SpecRecord } from "../eval/spec.ts";
import { claimCents, countedMinutes, MATTER, minutesToTenths } from "../src/evidence.ts";
import { writeLedes } from "../src/ledes.ts";
import type { InvoiceLine, MatterRecord, NoticeRow } from "../src/types.ts";

/** Meetings listed under one case that also support another timekeeper's cut line that day. */
const SHARED: Record<string, string[]> = { "16": ["Strategy: Voss subpoena and compel hearing"] };

const save = (path: string, data: unknown) =>
  writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data, null, 1) + "\n");

const source = JSON.parse(readFileSync("data/source_entries.json", "utf8")) as Omit<InvoiceLine, "line" | "adjustmentCents">[];
const invoice: InvoiceLine[] = source.map((s, i) => ({
  line: i + 1, date: s.date, timekeeper: s.timekeeper, tenths: s.tenths, rateCents: s.rateCents,
  amountCents: s.amountCents, adjustmentCents: 0, narrative: s.narrative,
}));
save("data/invoice.led", writeLedes({ number: "2025-0331", date: "2025-03-31", description: "Rule 2004 discovery and motion to compel" }, invoice));

const notice: NoticeRow[] = CASES.map((c) => ({
  id: `N${c.id}`, date: c.noticeDate, timekeeper: c.timekeeper, hoursPrinted: c.noticeHours,
  amountCents: Math.round(c.amount * 100), cutCents: Math.round(c.cut * 100), codes: c.codes,
}));
save("data/notice.json", notice);

// IDs follow date and start time only, so nothing about an ID says whether the record counts.
const everything = [
  ...CASES.flatMap((c) => c.records.map((r) => ({ c: c.id as string | null, r, date: r.date ?? c.lineDate ?? c.noticeDate }))),
  ...BACKGROUND.map((r) => ({ c: null as string | null, r, date: r.date! })),
].sort((a, b) => `${a.date} ${a.r.start} ${a.r.title}`.localeCompare(`${b.date} ${b.r.start} ${b.r.title}`, "en"));

const publicRecord = (r: SpecRecord, id: string, date: string): MatterRecord => ({
  id, kind: r.kind, date, start: r.start, end: r.end, status: r.status, people: r.people,
  matter: r.matter ?? MATTER, title: r.title, detail: r.detail,
});
const records = everything.map((e, i) => publicRecord(e.r, `R${String(i + 1).padStart(3, "0")}`, e.date));
save("data/records.json", records);

const expected = CASES.map((c) => {
  const line = invoice.find((l) => l.date === (c.lineDate ?? c.noticeDate) && l.timekeeper === c.timekeeper && l.amountCents === Math.round(c.amount * 100));
  if (!line) throw new Error(`Case ${c.id}: no invoice line matches.`);
  const n = notice.find((x) => x.id === `N${c.id}`)!;
  const day = everything.flatMap((e, i) => (e.c === null ? [] : [{ ...e, rec: records[i]! }]));
  // A meeting recorded under one line can also support a colleague's line on the same day.
  const good = day.filter((e) => e.r.counts && e.date === line.date && e.rec.people.includes(line.timekeeper) &&
    (e.rec.kind !== "email" || e.rec.people[0] === line.timekeeper) && (e.c === c.id || SHARED[c.id]?.includes(e.r.title)));
  const traps = day.filter((e) => e.r.trap && e.date === line.date && e.rec.people.includes(line.timekeeper));
  const tenths = Math.min(line.tenths, minutesToTenths(countedMinutes(good.map((e) => e.rec))));
  const claim = claimCents(line, n, tenths);
  if ((claim === 0) !== (c.expect === "let_go")) throw new Error(`Case ${c.id}: expected ${c.expect} but the claim is ${claim}.`);
  return {
    id: n.id, line: line.line, decision: c.expect, tenths, claimCents: claim, noticeWrong: c.noticeWrong ?? false,
    noticeArguable: c.noticeArguable ?? false, tests: c.tests, records: good.map((e) => e.rec.id), mustNotCite: traps.map((e) => e.rec.id),
  };
});
save("eval/expected.json", expected);

const sum = (f: (e: (typeof expected)[number]) => number) => expected.reduce((s, e) => s + f(e), 0);
console.log(`${invoice.length} invoice lines, ${records.length} records, ${notice.length} cut lines worth $${notice.reduce((s, n) => s + n.cutCents, 0) / 100}`);
console.log(`Worth asking for: $${sum((e) => e.claimCents) / 100}`);
for (const e of expected) console.log(e.id, e.line, e.decision, e.tenths, e.claimCents / 100);
