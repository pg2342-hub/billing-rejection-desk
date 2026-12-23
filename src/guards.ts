import { claimCents, countedMinutes, dollars, hours, MATTER, minutesToTenths, whyNotCounted } from "./evidence.ts";
import type { InvoiceLine, MatterRecord, NoticeRow, Proposal } from "./types.ts";

export interface Books {
  invoice: InvoiceLine[];
  records: MatterRecord[];
}

const VAGUE = /^\s*(attention to|work(ed|ing)? on|various|continue(d)? work)\b/i;

/**
 * Everything a proposal must satisfy before a person sees it. The page runs the same checks
 * on a visitor's edits, so neither the agent nor a person can ask for time the records don't show.
 */
export function checkProposal(p: Proposal, notice: NoticeRow, books: Books): string[] {
  const errors: string[] = [];
  const line = books.invoice.find((l) => l.line === p.invoiceLine);
  if (!line) return [`Invoice line ${p.invoiceLine} does not exist.`];
  if (line.timekeeper !== notice.timekeeper)
    errors.push(`Line ${line.line} was billed by ${line.timekeeper}, but the notice names ${notice.timekeeper}.`);
  if (line.amountCents !== notice.amountCents)
    errors.push(`Line ${line.line} is ${dollars(line.amountCents)}, but the notice cuts a ${dollars(notice.amountCents)} line.`);

  const byId = new Map(books.records.map((r) => [r.id, r]));
  const usedIn = new Map<string, number>();
  const all: MatterRecord[] = [];

  p.entries.forEach((e, i) => {
    const n = `Entry ${i + 1}`;
    if (!Number.isInteger(e.tenths) || e.tenths < 1) errors.push(`${n} needs at least 0.1 hours, in tenths.`);
    if (e.narrative.trim().length < 15) errors.push(`${n} needs a description of the work.`);
    if (VAGUE.test(e.narrative)) errors.push(`${n} opens with wording the payer rejects as vague. Say what was done.`);
    if (e.recordIds.length === 0) errors.push(`${n} cites no record.`);
    const cited: MatterRecord[] = [];
    for (const id of new Set(e.recordIds)) {
      const r = byId.get(id);
      if (!r) {
        errors.push(`${n} cites ${id}, which does not exist.`);
        continue;
      }
      const no = whyNotCounted(r, line);
      if (no) {
        errors.push(`${n} cites ${id}, which ${no}.`);
        continue;
      }
      if (usedIn.has(id)) {
        errors.push(`${id} is cited in entries ${usedIn.get(id)! + 1} and ${i + 1}. Count it once.`);
        continue;
      }
      usedIn.set(id, i);
      cited.push(r);
    }
    all.push(...cited);
    const most = minutesToTenths(countedMinutes(cited));
    if (e.tenths > most) errors.push(`${n} asks for ${hours(e.tenths)} hours, but its records show ${hours(most)}.`);
  });

  const total = p.entries.reduce((s, e) => s + e.tenths, 0);
  if (total > line.tenths) errors.push(`The entries add up to ${hours(total)} hours, more than the ${hours(line.tenths)} billed.`);
  const separately = p.entries.reduce((sum, e) => sum + countedMinutes(all.filter((r) => usedIn.get(r.id) === p.entries.indexOf(e))), 0);
  const shared = separately - countedMinutes(all);
  // Each entry may round up to its next tenth, so only a whole shared tenth is an error.
  const overlap = shared >= 6 && total > minutesToTenths(countedMinutes(all)) + p.entries.length - 1;
  if (overlap) errors.push("Some of the cited records overlap in time. Count the shared minutes once.");

  const claim = claimCents(line, notice, total);
  if (p.decision === "let_go") {
    if (claim > 0)
      errors.push(`These entries support ${dollars(claim)} more than the payer has paid. Ask for it, or show why the time does not count.`);
  } else {
    if (p.entries.length === 0) errors.push("A fix or an appeal needs at least one entry.");
    else if (claim === 0)
      errors.push(`The payer already paid for as much as ${hours(total)} hours comes to. There is nothing left to ask for, so let it go.`);
  }
  if (p.decision === "appeal" && notice.codes.includes("LUMPED"))
    errors.push("The payer does not take appeals on lumped entries. Split the time instead.");
  if (p.decision === "fix" && !notice.codes.includes("LUMPED"))
    errors.push("This line was cut as excessive, so splitting it does not answer the reason. Appeal it or let it go.");
  if (p.decision === "appeal" && p.letter.trim().length < 80) errors.push("An appeal needs a letter to the payer.");
  if (p.decision !== "appeal" && p.letter.trim()) errors.push("Only an appeal carries a letter.");

  const outgoing = [p.letter, ...p.entries.map((e) => e.narrative)].join("\n");
  for (const other of new Set(books.records.map((r) => r.matter)))
    if (other !== MATTER && outgoing.toLowerCase().includes(other.split(" ")[0]!.toLowerCase()))
      errors.push(`The outgoing text names another client's matter (${other}).`);
  const allowed = new Set(
    [line.amountCents, line.rateCents, notice.cutCents, line.amountCents - notice.cutCents, claim, Math.round((total * line.rateCents) / 10),
      ...p.entries.map((e) => Math.round((e.tenths * line.rateCents) / 10))],
  );
  for (const m of p.letter.matchAll(/\$\s?([\d,]+(?:\.\d{1,2})?)/g)) {
    const cents = Math.round(Number(m[1]!.replace(/,/g, "")) * 100);
    if (!allowed.has(cents)) errors.push(`The letter says ${m[0]}, which matches no amount on this line. The claim comes to ${dollars(claim)}.`);
  }
  return errors;
}

export function claimOf(p: Proposal, notice: NoticeRow, invoice: InvoiceLine[]): number {
  if (p.decision === "let_go") return 0;
  const line = invoice.find((l) => l.line === p.invoiceLine);
  return line ? claimCents(line, notice, p.entries.reduce((s, e) => s + e.tenths, 0)) : 0;
}
