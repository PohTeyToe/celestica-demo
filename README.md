# Account brief, checked against the filing

Type a ticker. The page pulls that company's 10-K figures live from SEC EDGAR and builds the short brief a Celestica seller would want before a first call: revenue and growth, margins, R&D and capital spending as a share of revenue, inventory, and which contract manufacturers its 10-K names (Celestica, Jabil, Flex, Sanmina and ten others), with the sentence that names them.

Every number in the brief lights green only after it is read back from the printed text and matched, at the precision printed, against the XBRL cell it came from. Tap a number to see that cell: tag, fiscal year, exact value, accession number, filing date, and links to the filing and to that tag's history at SEC (the row with the same accession is the cell).

Live page: https://celestica-demo.vercel.app

Built from two Celestica job postings and public SEC filings. Not made with or for Celestica, and Celestica isn't involved.

## What to try

- Celestica (CLS) loads first. Its headline is computed from its FY2025 10-K.
- Tap Luminar (LAZR). Its 10-K says Celestica ran final assembly of its LiDAR sensors, then sent a notice of termination on November 1, 2025.
- Tap Arista (ANET). Its 10-K names Jabil, Sanmina and Foxconn as its primary manufacturing partners.
- Type any US-listed ticker that files a 10-K.
- Drag the year slider. The brief rebuilds for that year and every number re-checks.
- In "Check a draft", change a number in the email or paste your own. Flip "Written from last year's 10-K" to see the stale-year mistake go red.
- Point your own agent at `/api/mcp` (see "For agents" on the page) and it gets the same checked cells and the same draft check as tools.

## What's real and what isn't

- Real and live: every figure, from SEC's companyfacts and submissions JSON through the proxy, which caches SEC's answers for up to an hour. The example companies paint first from a copy saved by `npm run snapshot` (same code, same data) and then refresh live; the status line says which.
- Real: the manufacturer sentences, read from the latest 10-K document through the proxy (results cached for up to an hour).
- Ours, and labelled as ours: the Celestica segment shown beside each company is a rough map from its SEC industry code. The role tag on each manufacturer sentence (supply chain, competitor, peer group, people link, relationship change) is a keyword rule.
- Simulated, and labelled: the "Written from last year's 10-K" draft puts last year's real numbers under this year's label.
- Example email: written by code from the cells, addressed to a made-up "Dana".
- No model runs on this site, and no key. Nothing a visitor types is saved.

## How the checks decide

- **Brief figures.** Each figure keeps the one or two cells it was printed from. `verifyFigure` parses the printed text, recomputes the true value from the cells (a ratio or a change for percentages), and requires a match at the printed precision: "$12.39B" matches $12,390,900,000, "$12.38B" doesn't. A written sign must match. A figure with no cell behind it is grey, never green.
- **Drafts** (`src/draft-check.ts`). A number turns green or red only when its sentence has a shape the checker fully reads: a dollar level ("revenue was $12.39B", "a net loss of $19.6M"), a margin or share ("gross margin was 12.1%"), or a year-on-year change ("revenue grew 28.5%"), each with an optional comparison ("more than", "no less than"). Each sentence is cut into clauses; a number takes its metric, year and direction from its own clause, and "up from $9.65B" means the year before. It must match that one cell, or the ratio built from two cells, sign included: an unsigned 118.5% margin does not match -118.5%. "$12.39B" said of inventory is wrong even though it is Celestica's revenue. Every citation after a number must resolve, and only to that number's cells. Grey on purpose: dollar changes ("rose by $2.7B"), margin changes (points or percent?), % changes in a loss, a base year other than the year before, quarters, numbers with no currency. Grey is never a pass.
- **Years.** Each fiscal year's value comes from that year's own 10-K, for the period that 10-K reports, so later restatements and prior-year comparatives are not used. Changes compare two years' own 10-Ks. The reporting period comes from SEC's filing index; for older 10-Ks a heavy filer's index no longer lists, the filing's latest period counts only if it ended within 300 days of the filing date, else that year is left out. Revenue uses the tag that reaches the latest period, tax-exclusive first on a tie; a goods-only tag is used only when the company tags no total.
- **Scope.** US GAAP 10-K filers. Foreign filers (20-F, 40-F) get a plain error. Celestica itself switched to 10-K for FY2024, so it has two years on file.

## The December test, kept below the fold

Before this version, Claude (`claude-sonnet-5-5` through the Claude Code CLI) wrote a brief on each of four public companies twice, once from memory and once through an MCP server over saved filings, and the checker scored both. One run per draft.

| Company | Market (my pick) | From memory, figures matched | Through MCP tools, figures matched |
|-|-|-|-|
| Enphase Energy (ENPH) | Industrial and Smart Energy | 6 of 6 | 17 of 17 |
| Mercury Systems (MRCY) | Aerospace and Defense | 4 of 9 | 15 of 15 |
| FormFactor (FORM) | Semiconductor Capital Equipment | 5 of 14 | 14 of 14 |
| ResMed (RMD) | HealthTech | 8 of 14 | 15 of 15 |
| **Total** | | **23 of 43** | **61 of 61** |

All four memory drafts quoted a fiscal year one behind the latest 10-K. Of the 61 tool-backed matches, 59 matched an XBRL cell and 2 (Enphase unit and country counts) matched the 10-K business text. 82 of 85 citations traced to a specific value. Full results: `runs/eval.json`; drafts and tool calls: `runs/`. The four drafts are a demo, not a benchmark.

## Pieces

| Path | What it is |
|-|-|
| `index.html`, `web/` | The page (Vite, plain TypeScript, no framework). |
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
npm install
npm test           # all tests
npm run dev        # page and /api on http://localhost:5173
npm run build      # static page into dist/
npm run snapshot   # refresh the saved example companies from EDGAR
```

Connect an agent to the live tools: `claude mcp add --transport http account-brief https://celestica-demo.vercel.app/api/mcp`. The December MCP server over saved data still runs over stdio: `claude mcp add sec-filings -- node /absolute/path/to/celestica-demo/src/server.ts`.
