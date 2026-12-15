// POST /api/mcp: the same checked cells as MCP tools, so an agent (Claude, Gemini CLI, Glean or any
// MCP client) drafts from figures that carry their source cell, then has its draft checked.
// Stateless, keyless, read-only. Each request builds a fresh server.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { buildBrief, verifyFigure, type FigureSpec } from "../src/brief.ts";
import { checkDraft, MAX_DRAFT } from "../src/draft-check.ts";
import { conceptUrl, type LiveCompany } from "../src/edgar.ts";
import { loadCompany, loadMentions } from "./_load.ts";

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }], isError: true });
const ticker = z.string().min(1).max(10).describe("Stock ticker of a US 10-K filer, e.g. CLS");

function figureOut(c: LiveCompany, f: FigureSpec) {
  return {
    label: f.label,
    printed: f.text,
    check: verifyFigure(f).status,
    cells: f.sources.map((s) => ({
      tag: s.tag,
      fiscalYear: s.fiscalYear,
      periodEnd: s.periodEnd,
      valueUSD: s.value,
      accession: s.accession,
      cite: `[FY${s.fiscalYear}, ${s.tag}, ${s.accession}]`,
      cellUrl: conceptUrl(c.cik, s.tag),
    })),
  };
}

export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: "account-brief", version: "2.0.0" });

  server.registerTool("get_account_brief", {
    description: "Account brief for a public company from its 10-K XBRL data on SEC EDGAR: revenue and change, margins, net income, R&D and capital spending as a share of revenue, inventory. Each figure is printed, checked against its source cells, and carries a citation. Quote figures exactly as printed and paste the citation after each.",
    inputSchema: z.object({ ticker, fiscal_year: z.number().int().min(1990).max(2100).optional().describe("Fiscal year; defaults to the latest on file") }),
  }, async ({ ticker: t, fiscal_year }) => {
    try {
      const c = await loadCompany({ ticker: t });
      const b = buildBrief(c, fiscal_year);
      if (fiscal_year !== undefined && b.fiscalYear !== fiscal_year) return fail(new Error(`No FY${fiscal_year} 10-K figures for ${c.ticker}. Years on file: ${b.years.join(", ")}.`));
      return text({
        company: c.legalName, ticker: c.ticker, sic: `${c.sic} ${c.sicDescription}`, celesticaSegment: `${c.segment.label} · ${c.segmentNote}`,
        fiscalYear: b.fiscalYear, yearsOnFile: b.years, filing: b.filing?.documentUrl,
        headline: { text: b.headline.text, figures: b.headline.figures.map((f) => figureOut(c, f)) },
        figures: [...b.rows.flatMap((r) => [r.main, r.side])].filter((x): x is FigureSpec => !!x).map((f) => figureOut(c, f)),
      });
    } catch (e) { return fail(e); }
  });

  server.registerTool("check_draft", {
    description: "Compare numbers with named annual USD filing cells as filed, excluding amendments and later restatements. Give the metric and amount. A simple sentence shares one year. Use FY25 or FY2025. A bare year does not identify a filing. Only drafts without any years default to the latest filing. Date each claim in comparisons. Give each move its own sentence. Sign a neutral change with + or −. Two amounts require an earlier base and a later target. Extra claims leave the whole sentence without cells. Give annual growth with at most one amount and only the preceding year as its base. Approximate amounts are compared at the written precision. Each number returns same, different or no_cell. Each number’s unread array quotes words in its sentence. The top-level unread array lists the other unread passages in draft order. A match is fully checked only if all these arrays are empty. Check the company, year and currency yourself.",
    inputSchema: z.object({ ticker, text: z.string().max(MAX_DRAFT) }),
  }, async ({ ticker: t, text: draft }) => {
    try {
      const c = await loadCompany({ ticker: t });
      const { figures, summary, unread } = checkDraft(draft, c);
      return text({
        company: c.name, ticker: c.ticker, summary, unread: unread.map(n=>n.text),
        numbers: figures.map(({raw, status, cell, description, unread=[]}) => ({written: raw, status, cell, description, unread})),
      });
    } catch (e) { return fail(e); }
  });

  server.registerTool("find_manufacturers", {
    description: "Contract manufacturers (Celestica, Jabil, Flex, Sanmina, Foxconn and others) named in the company's latest 10-K, with the sentences that name them and a keyword-rule role tag. Read the sentence before relying on the tag.",
    inputSchema: z.object({ ticker }),
  }, async ({ ticker: t }) => {
    try {
      const c = await loadCompany({ ticker: t });
      if (!c.latest10K) return text({ company: c.legalName, mentions: [] });
      const doc = c.latest10K.documentUrl.split("/").at(-1)!;
      const m = await loadMentions(c.cik, c.latest10K.accession, doc);
      return text({ company: c.legalName, filing: m.url, mentions: m.mentions });
    } catch (e) { return fail(e); }
  });
  return server;
}

const handler = createMcpHandler(() => buildMcpServer());
export const POST = (request: Request) => handler.fetch(request);
export const GET = (request: Request) => handler.fetch(request);
export const DELETE = (request: Request) => handler.fetch(request);
