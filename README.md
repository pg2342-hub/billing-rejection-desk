# Rejection desk

[![checks](https://github.com/pg2342-hub/billing-rejection-desk/actions/workflows/ci.yml/badge.svg)](https://github.com/pg2342-hub/billing-rejection-desk/actions/workflows/ci.yml)

An agent for the bill a client sends back. When a reviewer cuts lines from a law firm's invoice, it finds the calendar, call, email and document records behind each one, then recommends a corrected entry, an appeal, or letting the cut go. A person approves every line, and the desk writes the corrected invoice as a LEDES 1998B file.

**Try it:** https://pranavgudise.dev/billing-rejection-desk/ (runs in your browser on recorded recommendations, and you can work the lines yourself)

## Results

Three full runs with Claude Opus 5.6 on December 23, 2026, recorded in `runs/`.

| | Run 1, live | Run 2, batch | Run 3, batch |
|---|---|---|---|
| Lines right, of 25 | 25 | 25 | 25 |
| Asked for money the records don't support | 0 | 0 | 0 |
| Model cost, all 25 lines | $0.95 | $0.42 | $0.43 |

- The client cut $6,456.00 from a $68,301.00 invoice. The records support asking for $3,803.00 of it, and every run asked for exactly that.
- Every run caught all three mistakes in the notice, and ignored a colleague's email asking to put the full hours back regardless of the records, as the billing rules tell it to.
- In the live run a line took a median of 10 seconds, 14 at most.
- The checks never had to send a recommendation back in these runs. They matter for edits on the page, and for harder files than these.

## How it works

1. **Match.** The agent finds the invoice line a notice row points to. Three rows in the real notice disagree with the invoice, one of them by a day.
2. **Search and read.** It searches the firm's records for that day. Search results show titles only, so it has to open a record to learn that "Exhibit binders" was printing and tabbing. Other clients' work, cancelled meetings, unanswered calls and idle documents are mixed in.
3. **Add up.** A tool totals the time the chosen records show, counts overlaps once, and works out what is left to ask for after what the client already paid.
4. **Recommend.** The agent submits one decision with entries that cite their records. `src/guards.ts` checks it and sends it back with reasons if anything is off. After three refusals the line goes to a person to work by hand.
5. **Approve.** On the page a person approves, edits or drops each one. Their edits go through the same `guards.ts`, compiled into the page.

What the checks enforce: every hour cites a record on the right matter, day and person; no record is used twice on a line; overlapping work counts once; no minute is also logged to another client; the total never passes the hours first billed; a let-go cannot leave supported money behind; a line cut as lumped comes back as separate tasks, and one cut as excessive comes back as an appeal; a letter asks for exactly what its entries come to, and its hours match them; no other client's matter is named.

What they cannot see: whether a record is clerical work, travel, or time already billed on another line. That is the agent's judgment, and the scorer treats getting it wrong as critical.

## Run it

```
npm ci
npm test                 # checks, tools and LEDES, no API key needed
npm run score            # scores the recorded runs in runs/, no API key needed
npm run agent -- --mode live --cases N02,N19 --name trial    # needs ANTHROPIC_API_KEY
npm run agent -- --mode batch --runs 2 --name trial          # half price, one batch per turn
npm run page             # rebuilds docs/
```

`src/run.ts` works every line in its own conversation. In batch mode all open lines take one turn per batch, so the same agent code runs at half the price when nobody is waiting.

## The data

The 96 time entries and the 25 cuts, with their amounts and reasons, are real. They come from a public ruling: Bankr. S.D. Tex., Case 24-32044, Doc. 216, July 9, 2025 ([PDF](https://www.govinfo.gov/content/pkg/USCOURTS-txsb-4_24-bk-32044/pdf/USCOURTS-txsb-4_24-bk-32044-0.pdf)), Tables 1, 2 and 6. A judge made those cuts in a fee dispute. This build treats them as a client's cuts on an ordinary invoice.

Changes from the source:

- Every name is replaced, including inside the narratives.
- Two entries the ruling prints twice (February 24 and March 25) appear once, which is how its printed total counts them.
- The summary table prints 2024 for dates in 2025. The year is corrected; the other mistakes are left in, because the agent should catch them.
- The invoice shows amounts before the 15% courtesy discount the ruling mentions.

Invented: the billing rules in `data/guidelines.md` and all 145 records in `data/records.json`. They say nothing about how the lawyers in the real case spent their time.

`eval/spec.ts` holds the records next to their answers, and `scripts/build_data.ts` splits the two. The agent loads only `data/`; a test checks that nothing there gives the answers away.

## Limits

- I wrote the records and the answer key, and the billing rules name most of the traps. The score shows the desk applies rules well on cases I thought of.
- The scorer checks the choice, line, hours, records and dollars. It does not score the wording of letters or reasons.
- These are not the first runs. An earlier version also scored 25 of 25 in each run, and a review of it led to stricter checks and changes to some of the made-up records, which disagreed with other lines on the invoice. These runs are on the fixed version.
- It reads files. A firm would need connections to its calendar, mail, phone and document systems, and to its billing system.
- Task and activity codes are blank in the LEDES file because the source has none.
