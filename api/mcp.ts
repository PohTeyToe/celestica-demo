// POST /api/mcp: the same checked cells as MCP tools, so an agent (Claude, Gemini CLI, Glean or any
// MCP client) drafts from figures that carry their source cell, then has its draft checked.
// Stateless, keyless, read-only. Each request builds a fresh server.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { buildBrief, verifyFigure, type FigureSpec } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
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
        company: c.legalName, ticker: c.ticker, sic: `${c.sic} ${c.sicDescription}`, celesticaSegment: `${c.segment.label} (${c.segmentNote})`,
        fiscalYear: b.fiscalYear, yearsOnFile: b.years, filing: b.filing?.documentUrl,
        headline: { text: b.headline.text, figures: b.headline.figures.map((f) => figureOut(c, f)) },
        figures: [...b.rows.flatMap((r) => [r.main, r.side])].filter((x): x is FigureSpec => !!x).map((f) => figureOut(c, f)),
      });
    } catch (e) { return fail(e); }
  });

  server.registerTool("check_draft", {
    description: "Check every number in a draft (an email, a brief, a slide note) against the company's 10-K cells. Each number is read against the metric, fiscal year and direction its own clause names (the latest year if none) and passes only if it matches that cell. Returns each number as verified, wrong (with what the filing says) or unsupported (can't check, not a pass).",
    inputSchema: z.object({ ticker, text: z.string().min(1).max(20000) }),
  }, async ({ ticker: t, text: draft }) => {
    try {
      const c = await loadCompany({ ticker: t });
      const r = checkDraft(draft, c);
      return text({ summary: { numbers: r.summary.figures, verified: r.summary.verified, wrong: r.summary.wrong, unsupported: r.summary.unsupported }, numbers: r.figures.map((f) => ({ written: f.raw, status: f.status, read_as: f.metric ? `${f.metric} FY${f.fiscalYear}` : undefined, matched: f.matched, filingSays: f.expected, note: f.note, sentence: f.context })) });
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
