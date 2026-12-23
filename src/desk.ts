import { claimOf } from "./guards.ts";
import { dollars } from "./evidence.ts";
import type { InvoiceLine, NoticeRow, Proposal } from "./types.ts";

/** The invoice line a notice row points to. If the date is wrong, the nearest line with the same person and amount. */
export function lineFor(n: NoticeRow, invoice: InvoiceLine[]): InvoiceLine {
  const gap = (l: InvoiceLine) => Math.abs(Date.parse(l.date) - Date.parse(n.date));
  const hit = invoice.filter((l) => l.timekeeper === n.timekeeper && l.amountCents === n.amountCents).sort((a, b) => gap(a) - gap(b))[0];
  if (!hit) throw new Error(`No invoice line matches notice row ${n.id}.`);
  return hit;
}

export interface Approved {
  notice: NoticeRow;
  proposal: Proposal;
}

/**
 * The corrected invoice. Approved fixes replace their line with the split entries, approved appeals keep
 * the line and add back only what is claimed, and every other cut is taken as an adjustment.
 */
export function correctedInvoice(invoice: InvoiceLine[], notice: NoticeRow[], approved: Approved[]): InvoiceLine[] {
  const byLine = new Map(approved.map((a) => [a.proposal.invoiceLine, a]));
  const cutByLine = new Map(notice.map((n) => [lineFor(n, invoice).line, n]));
  const out: InvoiceLine[] = [];
  for (const l of invoice) {
    const a = byLine.get(l.line);
    const n = a?.notice ?? cutByLine.get(l.line);
    if (!n) {
      out.push({ ...l });
      continue;
    }
    const target = l.amountCents - n.cutCents + (a ? claimOf(a.proposal, n, invoice) : 0);
    if (a?.proposal.decision === "fix") {
      const parts = a.proposal.entries.map((e) => ({
        ...l, tenths: e.tenths, amountCents: Math.round((e.tenths * l.rateCents) / 10), adjustmentCents: 0, narrative: e.narrative,
      }));
      // Any gap between the split entries and what may be claimed is an adjustment on the last one.
      parts.at(-1)!.adjustmentCents = target - parts.reduce((s, p) => s + p.amountCents, 0);
      out.push(...parts);
    } else {
      out.push({ ...l, adjustmentCents: target - l.amountCents });
    }
  }
  return out.map((l, i) => ({ ...l, line: i + 1 }));
}

export function letters(approved: Approved[], invoiceNumber: string): string {
  return approved
    .filter((a) => a.proposal.decision === "appeal")
    .map((a) => `Invoice ${invoiceNumber}, line ${a.proposal.invoiceLine}\nCut: ${dollars(a.notice.cutCents)} (${a.notice.codes.join(" and ").toLowerCase()})\n\n${a.proposal.letter.trim()}\n`)
    .join("\n" + "-".repeat(60) + "\n\n");
}
