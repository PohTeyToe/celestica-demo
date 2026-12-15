# Account Briefs with Receipts

An independent demo for people preparing a manufacturing sales call. The saved Sonnet 5.5 brief correctly estimated Celestica’s FY2024 revenue at $9.65B. It explicitly left out FY2025. Celestica filed that year’s 10-K on February 27, 2026, with $12.39B in revenue.

[Public site](https://celestica-demo.vercel.app) · [Celestica draft](runs/CLS/v1.md) · [FY2025 filing](https://www.sec.gov/Archives/edgar/data/1030894/000103089426000011/cls-20251231.htm)

## Try it

- The sample email puts the older revenue under FY2025. **Use FY2025** updates the illustration and the sample. **See the evidence** shows both filings. Pause the scan or use reduced motion.
- Choose **Mercury** for a different problem. The approximate FY2025 revenue in its draft was $989M, about $77M above the filed $912,020,000. Compare growth and net income too. **Luminar** puts a supplier question on the same two sheets. Open the notice and the draft to read both passages.
- Pick a company or look up a US stock ticker. Paste an email. Select a result to highlight the number in your text. **My text** keeps your edits per company until you reload. **Before you send** opens a [seller checklist](outputs/SOP.md).
- Choose a fiscal year on the chart. Open any figure for its SEC tag, accession and amount. The mock email follows the year you picked. Name a fiscal year to use a specific filing.
- Read the actual sentence about Celestica in Luminar's filing. Switch manufacturers or compare accounts before assuming a relationship is current.
- Explore both sets of December drafts by company and figure. The [account CSV](public/account-table.csv) opens in Google Sheets. It contains the four historical accounts.
- Run `check_draft` in Live tools. The page sends the current draft to its HTTP MCP endpoint and displays the result inline.

## Data boundaries

- The robot and paper documents are an illustration. The scene uses saved drafts and original filing cells in `public/snapshot` for Celestica, Mercury and Luminar. The live brief starts on the latest year available.
- The selected account uses public SEC submissions and company facts. Examples open from saved data while the API refreshes them. The SEC proxy caches responses for up to an hour. Ticker and year coverage depend on the SEC's index and available US GAAP tags.
- The selected company's manufacturer scan reads the latest 10-K. The other examples in the folder use saved excerpts. Industry assignments and suggested questions are editorial choices. A keyword rule guesses the role of a named manufacturer. A mention alone cannot establish who currently builds a product.
- The mock email and mock year mix-up use a template with real figures. The latter deliberately labels prior-year figures with the selected year.
- Checking while you type happens in the browser. The live tool sends the draft to `/api/mcp` only when requested. The app has no draft database, AI key or runtime model. Celestica has no involvement in the demo.

## How the checks decide

The brief keeps the source cells behind each figure. Open a figure for its filing and exact value. Ratios use two cells. The live editor and HTTP `check_draft` share the same comparison for drafts up to 25,000 characters.

- **Same.** Try "FY2025 revenue was $12.39B." for Celestica. The row names the company, fiscal year, metric, period end and annual USD basis. The filing has $12,390,900,000. The row shows $12.39B. If you give fewer digits than the usual display, the row explains any rounding or truncation. Zero never matches a nonzero amount.
- **Different.** Change the number to $9.65B. The row shows the FY2025 filing amount. Click it to select the number in your text.
- **Unread text.** Try "In Ontario, FY2025 revenue was $12.39B." The number matches. The row quotes "In Ontario" because the filing cell covers the whole company. A number that differs still appears in red.
- **No cell.** Change "revenue" to "deferred revenue" or add "per customer" to the amount. The row quotes the words it cannot use. Dollars cannot stand in for a percentage.

Give a complete metric phrase and an amount. A simple sentence can share one fiscal year. Write FY25, FY’25, FY2025, fiscal ’25, fiscal year 2025 or the 2025 fiscal year. Short labels use the 2000s. A bare 2025 rules out the latest filing without naming a fiscal year. Only a draft with no years defaults to the latest filing. Otherwise, date each sentence that gives a figure. For a comparison or a sentence with multiple years, date each claim separately. Try “FY2025 revenue was $912.0M, compared with $835.3M in FY2024.” A missing date leaves that amount without a cell. Relative periods and quarters have no cell.

Give each move its own sentence. With Mercury selected, try "FY2025 revenue rose to $912.0M." The checker uses the previous year as the starting point. For "FY2025 revenue was $912.0M, down from $973.9M in FY2023." it uses the two years you named. Both amounts need dated filing cells, and the starting year must come first in time. A wrong direction counts as different on the later row.

For annual growth, give one rate and at most one amount. Try “FY2025 revenue was up 9.2%.” Give “a change of” a + or − sign. A named base must be the preceding year, as in "FY2025 revenue growth was 9.2% vs FY2024." If a sentence with a direction word adds another claim, every number in it gets No cell. Split the claims into separate sentences to check them.

Put a greeting on a line of its own, followed by a blank line. Use a first name, a full name, a title and full name, or a role. You can address several people with commas, “and” or “&”. If you greet another listed company, “you” and “your” cannot identify the selected company. Give the company name in the claim. Right before an amount, “about”, “approximately”, “approx.”, “roughly”, “around” or “~” mean the printed figure is compared at the written precision. The same rule applies to prose and lists. Bounds such as “up to” and “almost” have no cell.

Try “Hi Mercury, I saw that your FY2025 revenue came in at $912.0M, up 9.2% from FY2024.” with Mercury Systems selected. The editor checks the amount and change separately. It checks direction against the previous year and reads “lost $37.9M” as a loss. The checker quotes "I saw that" beside the comparison.

The editor and HTTP tool compare the number independently of the surrounding text. Each row has a `same`, `different` or `no_cell` status. The HTTP response includes the written amount, description, filing cell when available and an array called `unread`. The summary counts rows with unread text separately. A match with unread text has a neutral check mark. Green means the entire row was checked.

Words from the figure’s own sentence stay on its row. The “Not read” block lists other unread text once, in draft order. Dashed underlines show those passages in the draft. Use “Show all” to see more than three quotes. Each HTTP row keeps its full `unread` array, with the row’s own words first.

Only the opening block can contain email headers. The editor quotes a nonempty `Subject:` or `Re:` for each comparison. `To:` and `From:` can identify addresses there. A figure in a header gets a No cell row. A subject like “20 minutes next week?” stays in the quoted text without adding a row. The same labels in the body are ordinary text.

A standalone title without final sentence punctuation applies to every following comparison. Titles stack even across blank lines, and a fiscal year heading preserves earlier titles. A parent bullet and its children share notes. Siblings share only the introduction, headings and any parent notes. The editor reads quoted replies as paragraphs and skips the `P.S.` marker. Explicit references to the figures can reach across paragraphs.

The editor accepts simple greetings, closing words, thanks and attributions to the selected company's filing. It quotes a greeting to another listed company. A name after a closing in a figure's paragraph stays in the quoted text. Check the quoted words before relying on the comparison.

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

The editor shows a separate breakdown for each saved draft. For example, the December scorer tested Mercury’s “under 30%” as a bound. The editor gives it “No cell”. Enphase’s unit and country counts come from business text and have no financial cell either.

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
| `src/draft-grammar.ts`, `src/draft-check.ts` | Supported phrases, figure extraction and the comparison shared by the page and `check_draft`. |
| `src/check.ts` | The December test's checker, kept as published so its results reproduce. |
| `api/mcp.ts` | `POST /api/mcp`. The same code as three MCP tools: `get_account_brief`, `check_draft`, `find_manufacturers`. Stateless and keyless. |
| `src/server.ts` | The MCP server from the December test: `list_companies`, `get_financials`, `get_filing_excerpt` over `data/sec-subset.json`. |
| `scripts/snapshot.ts` | Saves the example companies through the same API code into `public/snapshot/`. |
| `scripts/evaluate.ts` | Reproduces the original scores and CSV, plus the dated follow-up scores and `public/follow-up.json`. |
| `test/` | Vitest checks the saved December results, the MCP tools, the brief and the manufacturer scan. Independent cases cover every supported metric phrase, unfamiliar modifiers, units, rounding and separate sentences. |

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


### Reproducing the draft checks

Run `npm run usefulness -- --history` from a clone with the historical revisions. It reads the same snapshots and the four committed sets in `test/fixtures` for each revision. The first set contains the earlier review’s 20 sentences. The second has 30 additional sentences. The other two have 20 emails and 12 lists. Each amount in these sets contains a dollar or percent sign, so numbered items and dates cannot inflate the count. Without `--history` the command uses just the current reader.

Run `npm test -- test/unread-property.test.ts` to insert invented words into every plain fixture comparison. The test checks that inserting text into the sentence, paragraph, heading, subject, body header, quoted reply, closing, child bullet or pointing note preserves the cell and number verdict and displays the inserted words. A separate paragraph with no reference must leave the comparison alone. The labels in `test/round-22.json` pair the old and new editor results for each draft. `test/round-23.json` records later changes and review 18. The key is in `test/unread.test.ts`.

The editor and MCP share the seven example accounts and a frozen copy of the SEC ticker directory. Run `node scripts/issuer-index.ts` to refresh it from the same source as ticker lookup. The greeting check runs locally. Use uppercase for a ticker. Shortened names of four letters or fewer can be ambiguous, so use the full company name or ticker.
