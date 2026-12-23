import type { InvoiceLine, Timekeeper } from "./types.ts";

/** LEDES 1998B: pipe-delimited, 24 fields, "[]" ends every line. It is the format most e-billing systems accept. */
export const FIELDS = [
  "INVOICE_DATE", "INVOICE_NUMBER", "CLIENT_ID", "LAW_FIRM_MATTER_ID", "INVOICE_TOTAL", "BILLING_START_DATE",
  "BILLING_END_DATE", "INVOICE_DESCRIPTION", "LINE_ITEM_NUMBER", "EXP/FEE/INV_ADJ_TYPE", "LINE_ITEM_NUMBER_OF_UNITS",
  "LINE_ITEM_ADJUSTMENT_AMOUNT", "LINE_ITEM_TOTAL", "LINE_ITEM_DATE", "LINE_ITEM_TASK_CODE", "LINE_ITEM_EXPENSE_CODE",
  "LINE_ITEM_ACTIVITY_CODE", "TIMEKEEPER_ID", "LINE_ITEM_DESCRIPTION", "LAW_FIRM_ID", "LINE_ITEM_UNIT_COST",
  "TIMEKEEPER_NAME", "TIMEKEEPER_CLASSIFICATION", "CLIENT_MATTER_ID",
] as const;

export const PEOPLE: Record<Timekeeper, { name: string; role: string }> = {
  NC: { name: "CALLOWAY, NORA", role: "PT" },
  TB: { name: "BRANDT, THEO", role: "AS" },
  PR: { name: "ROURKE, PAUL", role: "OC" },
};

export interface InvoiceHead {
  number: string;
  date: string;
  description: string;
}

const compact = (iso: string) => iso.replaceAll("-", "");
const expand = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const money = (cents: number) => (cents / 100).toFixed(2);
const cents = (s: string) => Math.round(Number(s) * 100);
/** A pipe or a line break inside a description would break the row it sits in. */
const clean = (s: string) => s.replace(/[|\[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim();

export const lineTotal = (l: InvoiceLine) => l.amountCents + l.adjustmentCents;

export function writeLedes(head: InvoiceHead, lines: InvoiceLine[]): string {
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const dates = lines.map((l) => l.date).sort();
  const rows = lines.map((l) =>
    [
      compact(head.date), head.number, "CLIENT-0417", "M-2041", money(total), compact(dates[0]!), compact(dates.at(-1)!),
      clean(head.description), String(l.line), "F", (l.tenths / 10).toFixed(2), money(l.adjustmentCents), money(lineTotal(l)),
      compact(l.date), "", "", "", l.timekeeper, clean(l.narrative), "FIRM-01", money(l.rateCents),
      PEOPLE[l.timekeeper].name, PEOPLE[l.timekeeper].role, "CM-2041",
    ].join("|") + "[]",
  );
  return ["LEDES1998B[]", FIELDS.join("|") + "[]", ...rows].join("\n") + "\n";
}

export function readLedes(text: string): { head: InvoiceHead; lines: InvoiceLine[] } {
  const rows = text.split(/\r?\n/).filter((r) => r.trim());
  if (rows[0] !== "LEDES1998B[]") throw new Error("Not a LEDES 1998B file: the first line must be LEDES1998B[].");
  if (rows[1] !== FIELDS.join("|") + "[]") throw new Error("The LEDES header row does not list the 24 expected fields in order.");
  let head: InvoiceHead | undefined;
  let stated = 0;
  const lines = rows.slice(2).map((row, i): InvoiceLine => {
    if (!row.endsWith("[]")) throw new Error(`Row ${i + 1} does not end with [].`);
    const f = row.slice(0, -2).split("|");
    if (f.length !== FIELDS.length) throw new Error(`Row ${i + 1} has ${f.length} fields, not ${FIELDS.length}.`);
    head ??= { number: f[1]!, date: expand(f[0]!), description: f[7]! };
    stated = cents(f[4]!);
    const l: InvoiceLine = {
      line: Number(f[8]), date: expand(f[13]!), timekeeper: f[17] as Timekeeper, tenths: Math.round(Number(f[10]) * 10),
      rateCents: cents(f[20]!), amountCents: cents(f[12]!) - cents(f[11]!), adjustmentCents: cents(f[11]!), narrative: f[18]!,
    };
    if (Math.round((l.tenths * l.rateCents) / 10) !== l.amountCents)
      throw new Error(`Line ${l.line}: hours times rate does not equal the amount.`);
    return l;
  });
  if (!head) throw new Error("The file has no line items.");
  const sum = lines.reduce((s, l) => s + lineTotal(l), 0);
  if (sum !== stated) throw new Error(`The lines add up to ${money(sum)}, but the invoice total says ${money(stated)}.`);
  return { head, lines };
}
