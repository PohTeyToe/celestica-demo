# Account Briefs with Receipts

An independent demo for people preparing a manufacturing sales call. The saved Sonnet 5.5 brief correctly estimated Celestica’s FY2024 revenue at $9.65B. It explicitly left out FY2025. Celestica filed that year’s 10-K on February 27, 2026, with $12.39B in revenue.

[Public site](https://celestica-demo.vercel.app) · [Celestica draft](runs/CLS/v1.md) · [FY2025 filing](https://www.sec.gov/Archives/edgar/data/1030894/000103089426000011/cls-20251231.htm)

## Try it

- **Use FY2025** updates the opening draft. **See the evidence** shows both filings. Pause the scan or use reduced motion.
- Choose **Mercury** for a different problem. The approximate FY2025 revenue in its draft was $989M, about $77M above the filed $912,020,000. Compare growth and net income too. **Luminar** opens the filing passage naming Celestica.
- Pick a company or look up a US stock ticker. Paste an email. Select a result to highlight the number in your text. **My text** keeps your edits per company until you reload. **Before you send** opens a [seller checklist](outputs/SOP.md).
- Choose a fiscal year on the chart. Open any figure for its SEC tag, accession and amount. The mock email follows the year you picked. A draft with no year uses the latest available fiscal year.
- Read the actual sentence about Celestica in Luminar's filing. Switch manufacturers or compare accounts before assuming a relationship is current.
- Explore both sets of December drafts by company and figure. The [account CSV](public/account-table.csv) opens in Google Sheets. It contains the four historical accounts.
- Run `check_draft` in Live tools. The page sends the current draft to its HTTP MCP endpoint and displays the result inline.

## Data boundaries

- The robot and paper documents are an illustration. The scene uses saved drafts and original filing cells in `public/snapshot` for Celestica and Mercury. The live brief starts on the latest year available.
- The selected account uses public SEC submissions and company facts. Examples open from saved data while the API refreshes them. The SEC proxy caches responses for up to an hour. Ticker and year coverage depend on the SEC's index and available US GAAP tags.
- The selected company's manufacturer scan reads the latest 10-K. The other examples in the folder use saved excerpts. Industry assignments and suggested questions are editorial choices. A keyword rule guesses the role of a named manufacturer. A mention alone cannot establish who currently builds a product.
- The mock email and mock year mix-up use a template with real figures. The latter deliberately labels prior-year figures with the selected year.
- Checking while you type happens in the browser. The live tool sends the draft to `/api/mcp` only when requested. The app has no draft database, AI key or runtime model. Celestica has no involvement in the demo.

## How the checks decide

- **Brief figures.** Each figure keeps the one or two cells it was printed from. `verifyFigure` parses the printed text, recomputes the true value from the cells (a ratio or a change for percentages), and requires a match at the printed precision: "$12.39B" matches $12,390,900,000, "$12.38B" doesn't. A written sign must match. A missing cell leaves the figure unverified.
- **Drafts.** The editor and `check_draft` compare each figure with a named cell for the selected company. They do not verify the surrounding sentence. Try “FY2025 revenue was $12.39B.” for Celestica. Each comparison shows the metric, fiscal year, period end, annual USD basis and filing figure. Ratios use the two stated inputs. Original annual filings are used as filed. Amendments and later restatements are excluded.
- **Precision.** Equality means the value rounded or truncated to the precision written. A nonzero cell never equals zero. Dollar figures cannot stand in for margins or shares. The checker uses the only year named in the draft or the latest year on file when a figure has no year of its own.
- **Review.** A recognized qualifier anywhere in the draft puts all its figures in amber. One quote explains the caution. Numerical comparisons stay visible. For example, “up to” marks a bound, and the tool compares the number alone. The vocabulary covers currencies, periods, forecasts, bounds, corrections, other issuers and changes of basis. It can miss names and unusual wording, or flag an unrelated phrase. Read the draft yourself.
- **MCP.** Both interfaces accept up to 25,000 characters. In the response, `verified` and `wrong` mean numerical equality and difference. `unsupported` means review. When a cell is available, `comparison` retains the numerical result even in amber. The response includes the source cells, the interpretation of an unsigned loss and any document warning.
- **Years.** Each fiscal year's value comes from that year's own 10-K, for the period that 10-K reports, so later restatements and prior-year comparatives are not used. Changes compare two years' own 10-Ks. The reporting period comes from SEC's filing index; for older 10-Ks a heavy filer's index no longer lists, the filing's latest period counts only if it ended within 300 days of the filing date, else that year is left out. Revenue uses the tag that reaches the latest period, tax-exclusive first on a tie; a goods-only tag is used only when the company tags no total.
- **Scope.** US GAAP 10-K filers. Foreign filers (20-F, 40-F) get a plain error. Celestica itself switched to 10-K for FY2024, so it has two years on file.

## The December test

In the recorded experiment, Claude (`claude-sonnet-5-5` through the Claude Code CLI) wrote a brief on each of four public companies twice, once from memory and once through an MCP server over saved filings, and the checker scored both. Each draft ran once. The December number checker scores these historical comparisons separately from the live editor.

| Company | Market (my pick) | From memory, figures matched | Through MCP tools, figures matched |
|-|-|-|-|
| Enphase Energy (ENPH) | Industrial and Smart Energy | 6 of 6 | 17 of 17 |
| Mercury Systems (MRCY) | Aerospace and Defense | 4 of 9 | 15 of 15 |
| FormFactor (FORM) | Semiconductor Capital Equipment | 5 of 14 | 14 of 14 |
| ResMed (RMD) | HealthTech | 8 of 14 | 15 of 15 |
| **Total** | | **23 of 43** | **61 of 61** |

All four memory drafts quoted a fiscal year one behind the latest 10-K. Of the 61 tool-backed matches, 59 matched an XBRL cell and 2 (Enphase unit and country counts) matched the 10-K business text. 82 of 85 citations resolved to a saved cell or excerpt. Of those, 77 pointed to financial cells and five to excerpts. Full results: `runs/eval.json`; drafts and tool calls: `runs/`. This was a single comparison on four companies. A limitation shows up in Mercury’s draft. The words “modestly positive” went unchecked even though the operating result was a $19.6M loss.

Today’s editor compares 102 of those 104 figures with financial cells. The two Enphase text counts have no financial cell. For Mercury’s “under 30%”, the December checker tested a bound. The editor compares the numeral with 28.6% instead. All eight drafts contain wording that triggers review, so their comparisons appear in amber.

## Follow-up on December 14, 2026

The same scorer ran separately over three more pairs of Sonnet 5.5 drafts. Each ran once, using the saved public snapshots for the tool runs. The business excerpt tool returned errors for all three companies.

| Company | Memory matches | Tool matches |
| --- | --- | --- |
| Celestica | 3 of 8 | 17 of 17 |
| Luminar | 7 of 10 | 18 of 19 |
| Arista Networks | 8 of 14 | 19 of 19 |
| **Total** | **18 of 32** | **54 of 55** |

Seven memory figures were wrong and seven were unsupported. Luminar’s tool draft gave +8.1% FY2024 revenue growth. The filed amounts give 8.0% to one decimal place. See [follow-up scores](runs/eval-2026-12-14.json). The original four-account CSV and totals remain separate.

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
| `scripts/evaluate.ts` | Reproduces the original scores and CSV, plus the dated follow-up scores and `public/follow-up.json`. |
| `test/` | Vitest checks the saved December results, the MCP tools, the brief and the manufacturer scan. The draft tests cover 191,400 mutations of the original inputs and add independent tests of every position in a multi-figure draft. |

## Run it

Needs Node 23.6 or newer.

```sh
npm ci
npm run typecheck
npm test           # all tests
npm run eval       # rescore both saved batches without generating drafts
npm run dev        # page and /api on http://localhost:5173
npm run build      # static page into dist/
npm run preview    # serve dist/ and the API routes locally
npm run snapshot   # optional, refresh the saved example companies from EDGAR
```

Connect an agent to the live tools with `claude mcp add --transport http account-brief https://celestica-demo.vercel.app/api/mcp`. The December MCP server over saved data still runs over stdio: `claude mcp add sec-filings -- node /absolute/path/to/celestica-demo/src/server.ts`.
