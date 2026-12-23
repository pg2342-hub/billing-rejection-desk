import { useMemo, useRef, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { correctedInvoice, letters, lineFor, type Approved } from "../src/desk.ts";
import { claimCents, countedMinutes, dollars, hours, minutesToTenths, whyNotCounted } from "../src/evidence.ts";
import { checkProposal, claimOf } from "../src/guards.ts";
import { lineTotal, PEOPLE, writeLedes, type InvoiceHead } from "../src/ledes.ts";
import type { InvoiceLine, MatterRecord, NoticeRow, Proposal, Timekeeper } from "../src/types.ts";

interface PageData {
  head: InvoiceHead;
  invoice: InvoiceLine[];
  notice: NoticeRow[];
  records: MatterRecord[];
  proposals: Record<string, Proposal | null>;
}
const data = JSON.parse(document.getElementById("desk-data")!.textContent!) as PageData;
const { invoice, notice, records } = data;

type Mode = "agent" | "mine";
interface Work {
  mode: Mode;
  draft: Proposal;
  status: "open" | "approved" | "let_go";
}

const NAMES: Record<string, string> = { NC: "Nora Calloway", TB: "Theo Brandt", PR: "Paul Rourke" };
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const why = (n: NoticeRow) => n.codes.map((c) => c.toLowerCase()).join(" and ");
const splits = (n: NoticeRow) => n.codes.includes("LUMPED");
const blank = (n: NoticeRow): Proposal => ({
  decision: splits(n) ? "fix" : "appeal", invoiceLine: lineFor(n, invoice).line, entries: [], letter: "", reason: "", noticeProblem: "",
});
const agentDraft = (n: NoticeRow): Proposal => structuredClone(data.proposals[n.id] ?? blank(n));

function draftLetter(p: Proposal, n: NoticeRow): string {
  const l = invoice.find((x) => x.line === p.invoiceLine)!;
  const total = p.entries.reduce((s, e) => s + e.tenths, 0);
  return `We ask you to restore ${dollars(claimCents(l, n, total))} on the ${day(l.date)} entry by ${NAMES[l.timekeeper]}. The time was spent as follows:\n` +
    p.entries.map((e) => `- ${hours(e.tenths)} hours: ${e.narrative}`).join("\n");
}

const VERB = { fix: "Split and resubmit", appeal: "Appeal", let_go: "Let it go" } as const;

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The billed day, drawn to scale. Filled blocks back the entries; hatched ones cannot count. */
function Day({ line, used, picked, onPick }: { line: InvoiceLine; used: Set<string>; picked: string | null; onPick: (id: string) => void }) {
  const mine = records.filter((r) => r.date === line.date && r.people.includes(line.timekeeper));
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const from = Math.min(9 * 60, ...mine.map((r) => Math.floor(min(r.start) / 60) * 60));
  const to = Math.max(17 * 60, ...mine.map((r) => Math.ceil((min(r.end) + 1) / 60) * 60));
  const x = (m: number) => ((m - from) / (to - from)) * 100;
  const row = { document: 0, calendar: 1, call: 1, email: 2 } as const;
  const ticks = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  return (
    <div className="day" role="group" aria-label={`Records for ${day(line.date)}`}>
      <div className="lanes">
        {["Documents", "Calls and meetings", "Email"].map((t) => <span key={t}>{t}</span>)}
      </div>
      <div className="plot">
        {ticks.map((t) => <i key={t} className="tick" style={{ left: `${x(t)}%` }}><b>{((t / 60 + 11) % 12) + 1}</b></i>)}
        {mine.map((r) => {
          const no = whyNotCounted(r, line);
          const a = min(r.start);
          const width = r.kind === "email" ? undefined : `max(10px, ${x(min(r.end)) - x(a)}%)`;
          return (
            <button key={r.id} type="button" onClick={() => onPick(r.id)} aria-pressed={picked === r.id}
              className={`rec ${r.kind} ${no ? "no" : used.has(r.id) ? "used" : "free"}`} style={{ left: `${x(a)}%`, width, "--row": row[r.kind] } as CSSProperties}
              aria-label={`${r.title}, ${r.start}, ${no ? "cannot count" : used.has(r.id) ? "counted" : "not counted"}`} title={r.title} />
          );
        })}
      </div>
    </div>
  );
}

function App() {
  const [work, setWork] = useState<Record<string, Work>>(() => Object.fromEntries(notice.map((n) => [n.id, { mode: "agent", draft: agentDraft(n), status: "open" }])));
  const [at, setAt] = useState(notice[0]!.id);
  const [picked, setPicked] = useState<string | null>(null);
  const pane = useRef<HTMLDivElement>(null);

  const n = notice.find((x) => x.id === at)!;
  const w = work[at]!;
  const p = w.draft;
  const line = invoice.find((l) => l.line === p.invoiceLine) ?? lineFor(n, invoice);
  const set = (change: Partial<Work>) => setWork((all) => ({ ...all, [at]: { ...all[at]!, ...change } }));
  const edit = (change: Partial<Proposal>) => set({ draft: { ...p, ...change } });
  /** A letter the page wrote follows the entries. One that Claude or the visitor wrote is left alone, and the checks say if it no longer fits. */
  const editEntries = (entries: Proposal["entries"], decision = p.decision) => {
    const next = { ...p, entries, decision };
    const ours = !p.letter || p.letter === draftLetter(p, n);
    edit(decision === "appeal" && ours ? { ...next, letter: entries.length ? draftLetter(next, n) : "" } : next);
  };
  const problems = useMemo(() => checkProposal(p, n, { invoice, records }), [p, n]);
  const claim = claimOf(p, n, invoice);
  const used = new Set(p.entries.flatMap((e) => e.recordIds));
  const locked = w.status !== "open";
  const rec = records.find((r) => r.id === picked && r.date === line.date) ?? null;

  const approved: Approved[] = notice.filter((x) => work[x.id]!.status === "approved").map((x) => ({ notice: x, proposal: work[x.id]!.draft }));
  const cut = notice.reduce((s, x) => s + x.cutCents, 0);
  const asking = approved.reduce((s, a) => s + claimOf(a.proposal, a.notice, invoice), 0);
  const settled = notice.filter((x) => work[x.id]!.status !== "open");
  const open = notice.length - settled.length;
  const undecided = notice.filter((x) => work[x.id]!.status === "open").reduce((s, x) => s + x.cutCents, 0);
  const letting = cut - asking - undecided;
  const appeals = approved.filter((a) => a.proposal.decision === "appeal").length;

  const go = (id: string) => {
    setAt(id);
    setPicked(null);
    if (window.innerWidth < 900) pane.current?.scrollIntoView({ block: "start" });
  };
  const settle = (status: Work["status"]) => {
    set({ status });
    const i = notice.findIndex((x) => x.id === at);
    const next = [...notice.slice(i + 1), ...notice.slice(0, i)].find((x) => work[x.id]!.status === "open");
    if (next) go(next.id);
  };
  const toggle = (r: MatterRecord) => {
    const entries = used.has(r.id)
      ? p.entries.map((e) => ({ ...e, recordIds: e.recordIds.filter((id) => id !== r.id) })).filter((e) => e.recordIds.length)
      : [...p.entries, { tenths: minutesToTenths(countedMinutes([r])), narrative: r.title, recordIds: [r.id] }];
    editEntries(entries, p.decision === "let_go" ? blank(n).decision : p.decision);
  };
  const start = (mode: Mode) => {
    setPicked(null);
    set({ mode, draft: mode === "agent" ? agentDraft(n) : blank(n), status: "open" });
  };
  const corrected = () => correctedInvoice(invoice, notice, approved);

  return (
    <section className="desk" aria-label="Rejection desk">
      <header className="bar">
        <div className="sum">
          <div><b>{dollars(cut)}</b><span>cut from a {dollars(invoice.reduce((s, l) => s + l.amountCents, 0))} invoice</span></div>
          <div><b className="g">{dollars(asking)}</b><span>you are asking for</span></div>
          <div><b>{dollars(letting)}</b><span>you are letting go</span></div>
          <div><b>{open}</b><span>{open === 1 ? "line" : "lines"} left to decide</span></div>
        </div>
        <div className="meter" role="img" aria-label={`${dollars(asking)} asked for, ${dollars(letting)} let go, ${dollars(undecided)} undecided`}>
          <i className="m-ask" style={{ width: `${(asking / cut) * 100}%` }} /><i className="m-go" style={{ width: `${(letting / cut) * 100}%` }} />
        </div>
      </header>

      <div className="panes">
        <ol className="queue" aria-label="Cut lines">
          {notice.map((x) => {
            const v = work[x.id]!;
            const c = claimOf(v.draft, x, invoice);
            return (
              <li key={x.id}>
                <button type="button" aria-current={x.id === at} onClick={() => go(x.id)}>
                  <span className="q1">{day(x.date)}<em>{x.timekeeper}</em></span>
                  <span className="q2">{dollars(x.cutCents)}</span>
                  <span className="q3">{why(x)}</span>
                  <span className={`q4 ${v.status}`}>{v.status === "open" ? "Open" : v.status === "let_go" || !c ? "Let go" : `Asking ${dollars(c)}`}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="work" ref={pane}>
          <div className="cutline">
            <div className="who"><h2>{day(line.date)}, {NAMES[n.timekeeper]}</h2><p>Line {line.line}. {hours(line.tenths)} hours at {dollars(line.rateCents)}, {dollars(line.amountCents)}</p></div>
            <div className="cutamt"><b>-{dollars(n.cutCents)}</b><span>{why(n)}</span></div>
            <blockquote>{line.narrative}</blockquote>
            {p.noticeProblem && <p className="flag"><b>The notice has a mistake.</b> {p.noticeProblem}</p>}
          </div>

          <Day line={line} used={used} picked={picked} onPick={setPicked} />
          <div className="recbox" aria-live="polite">
            {rec ? (
              <>
                <p><b>{rec.title}</b> <code>{rec.id}</code><br />{rec.start}{rec.end !== rec.start && ` to ${rec.end}`}, {rec.kind}, {rec.status}, {rec.people.map((x) => NAMES[x] ?? x).join(", ")}</p>
                <p>{rec.detail}</p>
                {whyNotCounted(rec, line)
                  ? <p className="cant">Cannot count: it {whyNotCounted(rec, line)}.</p>
                  : !locked && <button type="button" onClick={() => toggle(rec)}>{used.has(rec.id) ? "Stop counting it" : `Count it (${countedMinutes([rec])} minutes)`}</button>}
              </>
            ) : <p className="key"><i className="k used" />counted <i className="k free" />not counted <i className="k no" />cannot count <span>Select a block to read the record.</span></p>}
          </div>

          <div className="seg" role="radiogroup" aria-label="Whose answer">
            <button type="button" role="radio" aria-checked={w.mode === "agent"} disabled={locked} onClick={() => start("agent")}>Claude's recommendation</button>
            <button type="button" role="radio" aria-checked={w.mode === "mine"} disabled={locked} onClick={() => start("mine")}>Work it yourself</button>
          </div>

          <div className="answer">
            <h3>{VERB[p.decision]}{p.decision !== "let_go" && claim > 0 && <> for {dollars(claim)}{claim < n.cutCents && <small> of the {dollars(n.cutCents)} cut</small>}</>}</h3>
            {w.mode === "agent" ? <p className="reason">{p.reason}</p> : !p.entries.length && <p className="reason">Select the blocks above that show real work on this line, and count them. {splits(n) ? "Each one becomes its own entry." : "They back the appeal."}</p>}
            {p.entries.length > 0 && (
              <table>
                <thead><tr><th>Hours</th><th>{p.decision === "fix" ? "Replacement entry" : p.decision === "appeal" ? "Work behind the appeal" : "What the records show"}</th><th>Records</th></tr></thead>
                <tbody>
                  {p.entries.map((e, i) => {
                    const change = (c: Partial<typeof e>) => editEntries(p.entries.map((y, j) => (j === i ? { ...y, ...c } : y)));
                    return (
                      <tr key={i}>
                        <td><input type="number" step="0.1" min="0" value={e.tenths / 10} disabled={locked} aria-label={`Hours for entry ${i + 1}`} onChange={(ev) => change({ tenths: Math.round(Number(ev.target.value) * 100) / 10 })} /></td>
                        <td><textarea rows={2} value={e.narrative} disabled={locked} aria-label={`Description for entry ${i + 1}`} onChange={(ev) => change({ narrative: ev.target.value })} /></td>
                        <td className="ids">{e.recordIds.map((id) => <button key={id} type="button" onClick={() => setPicked(id)}>{id}</button>)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {p.decision === "appeal" && p.entries.length > 0 && (
              <label className="letter">Letter to the payer<textarea rows={8} value={p.letter} disabled={locked} onChange={(ev) => edit({ letter: ev.target.value })} /></label>
            )}
            {!locked && p.decision === "appeal" && p.entries.length > 0 && p.letter !== draftLetter(p, n) && (
              <button type="button" className="redo" onClick={() => edit({ letter: draftLetter(p, n) })}>Rewrite the letter from the entries</button>
            )}
            {!locked && (p.entries.length > 0 || p.decision === "let_go") && (problems.length
              ? <ul className="bad">{problems.map((e) => <li key={e}>{e}</li>)}</ul>
              : <p className="good">Passes every check. <span>The checks can't tell clerical work, travel or time billed on another line, so read the records.</span></p>)}
            <div className="acts">
              {locked
                ? <button type="button" onClick={() => set({ status: "open" })}>Reopen this line</button>
                : (
                  <>
                    <button type="button" className="primary" disabled={problems.length > 0} onClick={() => settle(p.decision === "let_go" ? "let_go" : "approved")}>{p.decision === "let_go" ? "Agree and let it go" : "Approve"}</button>
                    {p.decision !== "let_go" && <button type="button" onClick={() => settle("let_go")}>Let the cut go instead</button>}
                  </>
                )}
            </div>
          </div>
        </div>
      </div>

      <footer className="out">
        <p>The corrected invoice comes to <b>{dollars(corrected().reduce((s, l) => s + lineTotal(l), 0))}</b>. Cuts you have not decided on stay cut.</p>
        <div>
          <button type="button" onClick={() => download(`invoice-${data.head.number}-corrected.txt`, writeLedes({ ...data.head, number: `${data.head.number}-R1` }, corrected()))}>Download invoice (LEDES)</button>
          <button type="button" disabled={!appeals} onClick={() => download("appeal-letters.txt", letters(approved, data.head.number))}>Download {appeals || ""} appeal {appeals === 1 ? "letter" : "letters"}</button>
        </div>
      </footer>
    </section>
  );
}

// Every timekeeper code on the invoice has a display name.
for (const t of Object.keys(PEOPLE) as Timekeeper[]) if (!NAMES[t]) throw new Error(`No name for ${t}.`);
createRoot(document.getElementById("desk")!).render(<App />);
