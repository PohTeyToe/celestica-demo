# Account Briefs with Receipts

An independent demo for people preparing a manufacturing sales call. Claude's saved Mercury Systems brief put FY2025 revenue near $989M. The report lists $912,020,000. The $77M headline is the rounded overstatement in the draft. It says nothing about lost sales.

[Public site](https://celestica-demo.vercel.app) · [Mercury draft](runs/MRCY/v1.md) · [FY2025 filing](https://www.sec.gov/Archives/edgar/data/1049521/000104952125000024/mrcy-20250627.htm)

## Try it

- On the inspection line, choose revenue, growth or net income. **See the evidence** opens the exact filing cells. **Fix this line** checks a rewritten sentence and updates the editor's **Brief above** sample. Undo any correction. The pause button stops the scan, and reduced motion keeps the illustration still.
- Pick a company or look up a US stock ticker. Paste an email. Select a result to highlight the number in your text. **My text** keeps your edits per company until you reload. **Before you send** opens a [seller checklist](outputs/SOP.md).
- Choose a fiscal year on the chart. Open any figure for its SEC tag, accession and amount. The mock email follows the year you picked. A draft with no year uses the latest available fiscal year.
- Read the actual sentence about Celestica in Luminar's filing. Switch manufacturers or compare accounts before assuming a relationship is current.
- Explore both sets of December drafts by company and figure. The [account CSV](public/account-table.csv) opens in Google Sheets. It contains the four historical accounts.
- Expand the live tools to run the editor contents through the HTTP MCP endpoint and inspect its response.

## Data boundaries

- The robot and paper documents are an illustration. The opening comparison uses the recorded Claude run in `public/experiment.json` and the corresponding Mercury filing cells in `public/snapshot/MRCY.json`. It stays on the year the draft quoted. The live brief starts on the latest year available.
- The selected account uses public SEC submissions and company facts. Examples open from saved data while the API refreshes them. The SEC proxy caches responses for up to an hour. Ticker and year coverage depend on the SEC's index and available US GAAP tags.
- The selected company's manufacturer scan reads the latest 10-K. The other examples in the folder use saved excerpts. Industry assignments and suggested questions are editorial choices. A keyword rule guesses the role of a named manufacturer. A mention alone cannot establish who currently builds a product.
- The mock email and mock year mix-up use a template with real figures. The latter deliberately labels prior-year figures with the selected year.
- Checking while you type happens in the browser. The live tool sends the draft to `/api/mcp` only when requested. The app has no draft database, AI key or runtime model. Celestica has no involvement in the demo.

## How the checks decide

- **Brief figures.** Each figure keeps the one or two cells it was printed from. `verifyFigure` parses the printed text, recomputes the true value from the cells (a ratio or a change for percentages), and requires a match at the printed precision: "$12.39B" matches $12,390,900,000, "$12.38B" doesn't. A written sign must match. A figure with no cell behind it is grey, never green.
- **Drafts** (`src/draft-check.ts`). A number turns green or red only when its sentence has a shape the checker fully reads: a dollar level ("revenue was $12.39B", "a net loss of $19.6M"), a margin or share ("gross margin was 12.1%"), or a year-on-year change ("revenue grew 28.5%"), each with an optional comparison ("more than", "no less than"). Each sentence is cut into clauses; a number takes its metric, year and direction from its own clause, and "up from $9.65B" means the year before. It must match that one cell, or the ratio built from two cells, sign included: an unsigned 118.5% margin does not match -118.5%. "$12.39B" said of inventory is wrong even though it is Celestica's revenue. Every citation after a number must resolve, and only to that number's cells. Examples left unverified include dollar changes ("rose by $2.7B"), margin changes (points or percent?), % changes in a loss, a base year other than the year before, quarters, numbers with no currency. Contradictory signs and directions remain unverified. The numeric comparison accepts rounding or truncation to the displayed precision. It cannot judge the prose or infer whether you chose the right company.
- **Years.** Each fiscal year's value comes from that year's own 10-K, for the period that 10-K reports, so later restatements and prior-year comparatives are not used. Changes compare two years' own 10-Ks. The reporting period comes from SEC's filing index; for older 10-Ks a heavy filer's index no longer lists, the filing's latest period counts only if it ended within 300 days of the filing date, else that year is left out. Revenue uses the tag that reaches the latest period, tax-exclusive first on a tie; a goods-only tag is used only when the company tags no total.
- **Scope.** US GAAP 10-K filers. Foreign filers (20-F, 40-F) get a plain error. Celestica itself switched to 10-K for FY2024, so it has two years on file.

## The December test

In the recorded experiment, Claude (`claude-sonnet-5-5` through the Claude Code CLI) wrote a brief on each of four public companies twice, once from memory and once through an MCP server over saved filings, and the checker scored both. One run per draft.

| Company | Market (my pick) | From memory, figures matched | Through MCP tools, figures matched |
|-|-|-|-|
| Enphase Energy (ENPH) | Industrial and Smart Energy | 6 of 6 | 17 of 17 |
| Mercury Systems (MRCY) | Aerospace and Defense | 4 of 9 | 15 of 15 |
| FormFactor (FORM) | Semiconductor Capital Equipment | 5 of 14 | 14 of 14 |
| ResMed (RMD) | HealthTech | 8 of 14 | 15 of 15 |
| **Total** | | **23 of 43** | **61 of 61** |

All four memory drafts quoted a fiscal year one behind the latest 10-K. Of the 61 tool-backed matches, 59 matched an XBRL cell and 2 (Enphase unit and country counts) matched the 10-K business text. 82 of 85 citations traced to a specific value. Full results: `runs/eval.json`; drafts and tool calls: `runs/`. This was a single comparison on four companies. A limitation shows up in Mercury’s draft. The words “modestly positive” went unchecked even though the operating result was a $19.6M loss.

## Pieces

| Path | What it is |
|-|-|
| `index.html`, `web/main.ts` | Live account, draft editor, supplier excerpts and agent controls in plain TypeScript. |
| `web/inspection.ts`, `web/trial.ts`, `web/line.svg` | Check the historical example, draw the inspection line and explore the recorded results. |
| `api/company.ts` | `GET /api/company?ticker=CLS`. Resolves the ticker, fetches companyfacts and submissions from SEC with a generic User-Agent, returns the reduced cells. SEC blocks browser requests to these endpoints, hence the route. |
| `api/mentions.ts` | `GET /api/mentions?cik=&accession=&doc=`. Reads one 10-K document and returns the contract manufacturers it names. Inputs are pattern-checked before any fetch. |
| `src/edgar.ts` | Picks one annual value per fiscal year per metric, the segment map, and the manufacturer scan. |
| `src/brief.ts` | Builds the brief, the headline and the example email; `verifyFigure` checks each figure against its cells. |
| `src/draft-check.ts` | The draft checker used by the page and the MCP `check_draft` tool. |
| `src/check.ts` | The December test's checker, kept as published so its results reproduce. |
| `api/mcp.ts` | `POST /api/mcp`. The same code as three MCP tools: `get_account_brief`, `check_draft`, `find_manufacturers`. Stateless and keyless. |
| `src/server.ts` | The MCP server from the December test: `list_companies`, `get_financials`, `get_filing_excerpt` over `data/sec-subset.json`. |
| `scripts/snapshot.ts` | Saves the example companies through the same API code into `public/snapshot/`. |
| `scripts/evaluate.ts` | Re-scores the December drafts into `runs/eval.json` and `public/experiment.json`. |
| `test/` | Vitest: checker rules, the December results reproduce, the MCP server over stdio, the brief and draft checks on saved EDGAR fixtures, the manufacturer scan. |

## Run it

Needs Node 23.6 or newer.

```sh
npm ci
npm run typecheck
npm test           # all tests
npm run dev        # page and /api on http://localhost:5173
npm run build      # static page into dist/
npm run preview    # serve dist/ and the API routes locally
npm run snapshot   # optional, refresh the saved example companies from EDGAR
```

Connect an agent to the live tools with `claude mcp add --transport http account-brief https://celestica-demo.vercel.app/api/mcp`. The December MCP server over saved data still runs over stdio: `claude mcp add sec-filings -- node /absolute/path/to/celestica-demo/src/server.ts`.
