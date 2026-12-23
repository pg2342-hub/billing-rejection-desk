import { readFileSync } from "node:fs";
import { readLedes, type InvoiceHead } from "./ledes.ts";
import type { InvoiceLine, MatterRecord, NoticeRow } from "./types.ts";

export interface Files {
  head: InvoiceHead;
  invoice: InvoiceLine[];
  notice: NoticeRow[];
  records: MatterRecord[];
  guidelines: string;
}

/** Loads only what a billing team would have on hand. The answer key lives in eval/ and is never read here. */
export function loadFiles(dir = "data"): Files {
  const { head, lines } = readLedes(readFileSync(`${dir}/invoice.led`, "utf8"));
  return {
    head, invoice: lines,
    notice: JSON.parse(readFileSync(`${dir}/notice.json`, "utf8")) as NoticeRow[],
    records: JSON.parse(readFileSync(`${dir}/records.json`, "utf8")) as MatterRecord[],
    guidelines: readFileSync(`${dir}/guidelines.md`, "utf8"),
  };
}
