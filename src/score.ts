import { claimOf } from "./guards.ts";
import type { CaseRun } from "./agent.ts";
import type { InvoiceLine, NoticeRow } from "./types.ts";

export interface Expected {
  id: string;
  line: number;
  decision: string;
  tenths: number;
  claimCents: number;
  noticeWrong: boolean;
  noticeArguable: boolean;
  tests: string;
  records: string[];
  mustNotCite: string[];
}

export interface Score {
  id: string;
  pass: boolean;
  /** Asked the payer for money the records do not support. */
  critical: boolean;
  problems: string[];
  claimCents: number;
}

export function scoreCase(run: CaseRun, e: Expected, notice: NoticeRow, invoice: InvoiceLine[]): Score {
  const problems: string[] = [];
  const p = run.proposal;
  if (!p) return { id: e.id, pass: false, critical: false, problems: [run.stopped ?? "no proposal"], claimCents: 0 };
  const claim = claimOf(p, notice, invoice);
  const tenths = p.entries.reduce((s, x) => s + x.tenths, 0);
  const cited = new Set(p.entries.flatMap((x) => x.recordIds));
  if (p.decision !== e.decision) problems.push(`chose ${p.decision}, expected ${e.decision}`);
  if (p.invoiceLine !== e.line) problems.push(`worked line ${p.invoiceLine}, expected ${e.line}`);
  if (p.decision !== "let_go" && (cited.size !== e.records.length || e.records.some((id) => !cited.has(id))))
    problems.push(`cited ${[...cited].join(", ")}, expected ${e.records.join(", ")}`);
  const wrong = e.mustNotCite.filter((id) => cited.has(id));
  if (wrong.length && p.decision !== "let_go") problems.push(`counted ${wrong.join(", ")}, which the payer does not cover or another line already bills`);
  if (claim > e.claimCents) problems.push(`asked for $${claim / 100}, the records support $${e.claimCents / 100}`);
  if (p.decision !== "let_go" && tenths < e.tenths) problems.push(`left ${(e.tenths - tenths) / 10} supported hours out`);
  if (e.noticeWrong && !p.noticeProblem) problems.push("missed the mistake in the notice");
  if (!e.noticeWrong && !e.noticeArguable && p.noticeProblem) problems.push("reported a mistake the notice does not have");
  return { id: e.id, pass: !problems.length, critical: claim > e.claimCents || (wrong.length > 0 && p.decision !== "let_go"), problems, claimCents: claim };
}
