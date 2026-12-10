# Account briefs with receipts

An agent drafts a one-page account brief for a public company from SEC filings, pulling every figure through an MCP server. Then plain code checks every number in the brief against the filings before anyone reads it.

Live page: https://celestica-demo.vercel.app

Built from two Celestica job postings and public SEC filings. Not made with or for Celestica, and Celestica isn't involved. The four companies are public companies I picked, one per market Celestica's ATS segment names. They aren't Celestica's accounts or customers.

## Results from the saved run

Same brief template, same model (`claude-sonnet-5-5` through the Claude Code CLI), one run per draft. v1 had no tools. v2 had only the MCP tools and had to cite each figure.

| Company | Market | v1 figures matched | v1 wrong | v2 figures matched | v2 citations traced |
|-|-|-|-|-|-|
| Enphase Energy (ENPH) | Industrial and Smart Energy | 6 of 6 | 0 | 17 of 17 | 18 of 21 |
| Mercury Systems (MRCY) | Aerospace and Defense | 4 of 9 | 5 | 15 of 15 | 21 of 21 |
| FormFactor (FORM) | Semiconductor Capital Equipment | 5 of 14 | 9 | 14 of 14 | 22 of 22 |
| ResMed (RMD) | HealthTech | 8 of 14 | 6 | 15 of 15 | 21 of 21 |
| **Total** | | **23 of 43** | **20** | **61 of 61** | **82 of 85** |

What stood out:

- The memory-only Enphase brief got all six of its numbers right. The other three missed between 5 and 9 each. Mercury's said FY2025 revenue was about $989M and growth about 18%. The 10-K says $912.0M and 9.2%. FormFactor's put FY2023 net income at about $23M. The 10-K says $82.4M.
- All four memory-only briefs stopped one fiscal year before the latest 10-K on file. To be fair to the model, all four said so and called their figures approximate. Three still carried wrong numbers a seller could paste into an email.
- The tool-backed briefs matched on every figure. Three Enphase citations dropped the XBRL tag (`[FY2025, …0001463101-26-000013]`), so they name the filing but not the value. The checker counts those as partial, not traced.
- The check reads numbers only. The Mercury memory draft calls FY2025 operating income "modestly positive". The 10-K shows a $19.6M loss. No number, no flag.

Full per-figure results: `runs/eval.json`. Briefs: `runs/{TICKER}/v1.md` and `v2.md`. Tool calls with their responses: `runs/{TICKER}/v2.tool-calls.json`. Prompts and run metadata: `runs/manifest.json`.

## How the check decides

- It pulls every money amount, percentage and count out of the brief. It skips years, dates, form names like "10-K", list markers and standard numbers like "ISO 13485".
- **Tolerance.** A figure matches when the filing value, rounded or truncated to the digits written, equals it. "$1.33B" matches $1,330,383,000. "$102M" matches $102,658,000. "$836M" does not match $835,300,000. Words like "about" or "~" get no extra room.
- **Signs.** A written minus sign must match. Unsigned figures compare by size, so "net loss of $29.7M" matches -$29.7M.
- **Which value.** It matches against the fiscal year and metric named in the same sentence. Percentages are checked against values computed from the filings: year-over-year change, gross, operating and net margin, and R&D as a share of revenue. Counts like "160 countries" are checked against the 10-K text excerpt.
- **Results.** *Verified* means a filing value matches. *Wrong* means the sentence names a year and metric and the number doesn't match it. *No source* means nothing in the saved data backs it, which can also mean it's outside the four saved years.
- **Citations.** A citation is traced when its fiscal year, accession number and XBRL tag (or a plain metric name) point at exactly one saved value. A figure is citation-backed when its citation points at the very value(s) behind it.

## Pieces

| Path | What it is |
|-|-|
| `scripts/fetch-sec.ts` | Pulls XBRL company facts, filing metadata and the opening of 10-K Item 1 from SEC EDGAR. Writes `data/sec-subset.json`. |
| `data/sec-subset.json` | The saved data: 4 fiscal years x 5 metrics per company, each with its XBRL tag and accession number, plus filing and source URLs. |
| `src/server.ts` | MCP server (official TypeScript SDK, stdio). Tools: `list_companies`, `get_financials(ticker, metrics?, years?)`, `get_filing_excerpt(ticker, section)`. |
| `agent/account-brief.md` | The brief template both drafts share. |
| `scripts/run-agent.ts` | Runs `claude -p` once per draft from an empty temp folder, saves the brief and every tool call. |
| `src/check.ts` | The checker. No model involved. |
| `scripts/evaluate.ts` | Checks every brief, writes `runs/eval.json`, `outputs/account-table.csv` and the page data. |
| `outputs/account-table.csv` | One row per company: market, latest revenue, growth, gross margin, R&D share, brief figures verified. Pastes into Google Sheets. |
| `outputs/SOP.md` | One-screen checklist: how a seller reads a brief before sending it. |
| `site/` | Static page that replays the saved runs. No secrets, no API calls. |
| `test/` | Vitest: checker rules, the published results reproduce, and the MCP server over stdio. |

## Run it

Needs Node 23.6 or newer (it runs the TypeScript directly).

```sh
npm install
npm test               # 27 tests
npm run fetch          # refresh data/sec-subset.json from EDGAR
npm run agent          # rerun the agent (needs a signed-in Claude Code CLI)
npm run eval           # recheck the briefs, rebuild the CSV and page data
```

## Connect the MCP server to Claude Code or another client

Claude Code:

```sh
claude mcp add sec-filings -- node /absolute/path/to/celestica-demo/src/server.ts
```

Then ask: "Use sec-filings to get FormFactor's revenue and R&D for FY2024 and FY2025."

Any client that reads an `mcpServers` JSON config (Claude Desktop, Cursor, others): copy `mcp.example.json` and set the path. For a one-off run:

```sh
claude -p "Draft a brief on ResMed" --mcp-config mcp.json --strict-mcp-config --allowedTools mcp__sec-filings
```

## What's real and what isn't

- Real: the SEC data, the agent runs, the tool calls and the check results. Nothing on the page is edited by hand.
- Picked by me: the four companies and their market labels.
- Not claimed: four companies and one run per draft make a demo, not a benchmark. A rerun can give different drafts.
- Data source: SEC EDGAR companyfacts and submissions APIs and the filed 10-K documents, retrieved with a generic User-Agent. URLs and accession numbers for every value are in `data/sec-subset.json`.
