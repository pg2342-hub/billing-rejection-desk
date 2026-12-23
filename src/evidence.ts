import type { InvoiceLine, MatterRecord, NoticeRow } from "./types.ts";

/** The firm counts a sent email as one tenth of an hour, however long the thread is. */
export const MINUTES_PER_SENT_EMAIL = 6;
export const MATTER = "Sorrell discovery";

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h! * 60 + m!;
};

const COUNTED = new Set(["held", "active", "sent"]);

/** Why a record cannot support time for this line, or null when it can. */
export function whyNotCounted(r: MatterRecord, line: Pick<InvoiceLine, "date" | "timekeeper">): string | null {
  if (r.matter !== MATTER) return `belongs to another matter (${r.matter})`;
  if (r.date !== line.date) return `is dated ${r.date}, not ${line.date}`;
  if (!r.people.includes(line.timekeeper)) return `does not involve ${line.timekeeper}`;
  if (r.kind === "email" && r.status === "sent" && r.people[0] !== line.timekeeper)
    return `was sent by ${r.people[0]}, not ${line.timekeeper}`;
  if (!COUNTED.has(r.status)) return `shows no time worked (${r.status})`;
  return null;
}

type Span = [number, number];

function spans(records: MatterRecord[]): Span[] {
  return records
    .filter((r) => r.kind !== "email")
    .map((r): Span => [toMinutes(r.start), toMinutes(r.end)])
    .sort((a, b) => a[0] - b[0]);
}

/** True when two records cover some of the same minutes. Emails have a sent time but no length. */
export function atTheSameTime(a: MatterRecord, b: MatterRecord): boolean {
  return a.kind !== "email" && b.kind !== "email" && a.date === b.date && toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

/** Whether a record shows someone working, whatever the matter. */
export const showsWork = (r: MatterRecord) => COUNTED.has(r.status);

/** Minutes covered by the records, counting overlapping work once. Emails add a flat amount each. */
export function countedMinutes(records: MatterRecord[]): number {
  let total = records.filter((r) => r.kind === "email").length * MINUTES_PER_SENT_EMAIL;
  let end = -1;
  for (const [a, b] of spans(records)) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

/** Time is billed in tenths, rounded up to the next one. */
export const minutesToTenths = (minutes: number) => Math.ceil(minutes / 6);

/** The most the firm can still ask for on a cut line, given the hours it can support. */
export function claimCents(line: InvoiceLine, notice: NoticeRow, tenths: number): number {
  const alreadyPaid = line.amountCents - notice.cutCents;
  const worth = Math.round((tenths * line.rateCents) / 10);
  return Math.min(notice.cutCents, Math.max(0, worth - alreadyPaid));
}

export const dollars = (cents: number) =>
  (cents < 0 ? "-" : "") + "$" + (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });

export const hours = (tenths: number) => (tenths / 10).toFixed(1);
