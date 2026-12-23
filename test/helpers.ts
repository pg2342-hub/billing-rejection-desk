import { readFileSync } from "node:fs";
import { loadFiles } from "../src/books.ts";
import type { Expected } from "../src/score.ts";
import { countedMinutes, dollars, minutesToTenths } from "../src/evidence.ts";
import type { Proposal } from "../src/types.ts";

export const files = loadFiles();
export const expected = JSON.parse(readFileSync("eval/expected.json", "utf8")) as Expected[];
export const noticeOf = (id: string) => files.notice.find((n) => n.id === id)!;
export const expectedOf = (id: string) => expected.find((e) => e.id === id)!;

/** The proposal the answer key implies: one entry per record, trimmed to the hours billed. */
export function ideal(id: string): Proposal {
  const e = expectedOf(id);
  let left = e.tenths;
  const entries = e.records.flatMap((rid) => {
    const r = files.records.find((x) => x.id === rid)!;
    const tenths = Math.min(left, minutesToTenths(countedMinutes([r])));
    left -= tenths;
    return tenths ? [{ tenths, narrative: `Review and revise: ${r.title}`, recordIds: [rid] }] : [];
  });
  return {
    decision: e.decision as Proposal["decision"], invoiceLine: e.line, entries,
    letter: e.decision === "appeal" ? `Please restore ${dollars(e.claimCents)}. The time on this line was needed, and the dated work below shows how it was spent and why it took that long.` : "",
    reason: "The records show this work.", noticeProblem: e.noticeWrong ? "The notice misstates this line." : "",
  };
}
