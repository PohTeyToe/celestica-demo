// MCP server over the saved SEC subset. Three read-only tools, stdio transport.
// Run: node src/server.ts
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { citationFor, excerptCitation, findCompany, loadDataset, METRIC_LABELS, type Dataset, type Metric } from "./data.ts";

const METRICS = Object.keys(METRIC_LABELS) as [Metric, ...Metric[]];

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

export function createServer(ds: Dataset = loadDataset()): McpServer {
  const server = new McpServer({ name: "sec-filings", version: "1.0.0" });
  const known = ds.companies.map((c) => c.ticker).join(", ");

  server.registerTool(
    "list_companies",
    {
      description: "List the companies in the saved SEC filing data, with market, fiscal years covered and their 10-K filings.",
      inputSchema: z.object({}),
    },
    async () =>
      json(
        ds.companies.map((c) => ({
          ticker: c.ticker,
          name: c.name,
          market: c.market,
          fiscalYearEndsMMDD: c.fiscalYearEnd,
          fiscalYears: [...new Set(c.facts.map((f) => f.fiscalYear))].sort(),
          filings: c.filings.map(({ accession, form, fiscalYear, periodEnd, filed }) => ({ accession, form, fiscalYear, periodEnd, filed })),
        })),
      ),
  );

  server.registerTool(
    "get_financials",
    {
      description:
        "Annual figures in USD from each fiscal year's own 10-K (XBRL). Every row carries a citation string; paste it after any figure you use.",
      inputSchema: z.object({
        ticker: z.string().describe("Ticker, e.g. ENPH"),
        metrics: z.array(z.enum(METRICS)).optional().describe("Defaults to all metrics"),
        years: z.array(z.number().int()).optional().describe("Fiscal years, e.g. [2024, 2025]. Defaults to all saved years"),
      }),
    },
    async ({ ticker, metrics, years }) => {
      const c = findCompany(ds, ticker);
      if (!c) return fail(`Unknown ticker "${ticker}". Known: ${known}`);
      const rows = c.facts
        .filter((f) => (!metrics || metrics.includes(f.metric)) && (!years || years.includes(f.fiscalYear)))
        .map((f) => ({ metric: f.metric, label: METRIC_LABELS[f.metric], fiscalYear: f.fiscalYear, periodEnd: f.periodEnd, valueUSD: f.value, tag: f.tag, accession: f.accession, citation: citationFor(f) }));
      if (rows.length === 0) return fail(`No rows for ${c.ticker} with those filters. Fiscal years saved: ${[...new Set(c.facts.map((f) => f.fiscalYear))].join(", ")}`);
      return json({ ticker: c.ticker, name: c.name, rows });
    },
  );

  server.registerTool(
    "get_filing_excerpt",
    {
      description: "Opening paragraphs of Item 1 (Business) from the company's latest 10-K, with a citation string.",
      inputSchema: z.object({ ticker: z.string(), section: z.enum(["business"]).default("business") }),
    },
    async ({ ticker, section }) => {
      const c = findCompany(ds, ticker);
      if (!c) return fail(`Unknown ticker "${ticker}". Known: ${known}`);
      const e = c.excerpts.find((x) => x.section === section)!;
      return json({ ticker: c.ticker, fiscalYear: e.fiscalYear, accession: e.accession, url: e.url, citation: excerptCitation(e), text: e.text });
    },
  );

  return server;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  await createServer().connect(new StdioServerTransport());
}
