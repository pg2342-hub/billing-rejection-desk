/** Money is integer cents and time is integer tenths of an hour everywhere, so totals never drift. */

export type Timekeeper = "NC" | "TB" | "PR";
export type ReasonCode = "LUMPED" | "EXCESSIVE";
export type Decision = "fix" | "appeal" | "let_go";

export interface InvoiceLine {
  line: number;
  date: string;
  timekeeper: Timekeeper;
  tenths: number;
  rateCents: number;
  amountCents: number;
  /** Negative when the firm has accepted a cut on this line. */
  adjustmentCents: number;
  narrative: string;
}

/** One row of the payer's rejection notice, as printed. It can disagree with the invoice. */
export interface NoticeRow {
  id: string;
  date: string;
  timekeeper: Timekeeper;
  hoursPrinted: string;
  amountCents: number;
  cutCents: number;
  codes: ReasonCode[];
}

export type RecordKind = "calendar" | "call" | "email" | "document";
export type RecordStatus =
  | "held"
  | "cancelled"
  | "declined"
  | "no answer"
  | "sent"
  | "received"
  | "active"
  | "idle";

export interface MatterRecord {
  id: string;
  kind: RecordKind;
  date: string;
  start: string;
  end: string;
  status: RecordStatus;
  people: string[];
  matter: string;
  title: string;
  detail: string;
}

export interface Entry {
  tenths: number;
  narrative: string;
  recordIds: string[];
}

export interface Proposal {
  decision: Decision;
  invoiceLine: number;
  /** Replacement entries for a fix, the backing breakdown for an appeal, or whatever the records do show for a let-go. */
  entries: Entry[];
  /** Appeal letter to the payer. Empty unless the decision is an appeal. */
  letter: string;
  /** Why, in one or two sentences, for the person who approves. */
  reason: string;
  /** What the notice itself got wrong, or empty. */
  noticeProblem: string;
}
