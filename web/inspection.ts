import { buildBrief, fmtMoney, truthOf, verifyFigure } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
import type { Report } from "../src/check.ts";
import type { Company } from "../src/model.ts";

type Run = {
  report: Pick<Report, "summary" | "figures">;
  text: string;
  latestYearQuoted: number;
  toolCalls: { tool: string }[];
};
export type Trial = {
  ranAt: string;
  model: string;
  totals: Record<"v1" | "v2", Report["summary"]>;
  companies: {
    name: string;
    ticker: string;
    market: string;
    latestFiscalYear: number;
    briefs: { v1: Run; v2: Run };
  }[];
};

export const topics = {
  rev: "Revenue",
  rev_g: "Revenue growth",
  ni: "Net income",
};
export type Topic = keyof typeof topics;

// Pair the actual recorded line with its own year's source, even after newer reports arrive.
export function inspect(company: Company, run: Run, topic: Topic, edited: boolean) {
  const year = run.latestYearQuoted;
  const brief = buildBrief(company, year);
  const source = brief.rows.flatMap(r => [r.main, r.side]).find(f => f?.id === topic);
  const label = topics[topic];
  const claim = run.report.figures.find(f => f.context.includes(`FY${year} ${label.toLowerCase()}:`));
  if (!source || brief.fiscalYear !== year || !claim || run.text.slice(claim.start, claim.end) !== claim.raw ||
      verifyFigure(source).status !== "verified") return;
  const actual = truthOf(source)!;
  const text = edited ? `FY${year} ${label} was ${source.text}.` : claim.context;
  const report = checkDraft(text, company);
  const result = report.figures[0];
  if (report.figures.length !== 1 || result.fiscalYear !== year || result.metric !== source.sources[0].metric ||
      result.status === "unsupported" || result.raw !== (edited ? source.text : claim.raw)) return;
  const match = result.status === "verified";
  const gap = claim.value - actual;
  const delta = topic === "rev_g" ? `${Math.abs(gap).toFixed(1)} points` :
    fmtMoney(Math.abs(gap)).replace(".0M", "M");
  let title = `Claude ${gap > 0 ? "overstated" : "understated"} ${label.toLowerCase()} by`;
  let highlight = delta;
  let end = ".";
  if (topic === "rev_g") title = `Claude ${gap > 0 ? "overstated" : "understated"} growth by`;
  if (topic === "ni" && claim.value > 0 && actual < 0) {
    title = "Claude called a";
    highlight = fmtMoney(-actual);
    end = " loss a profit.";
  }
  if (match) {
    title = `${topic === "rev_g" ? "Growth" : label} matches the filing at`;
    highlight = source.text;
    end = ".";
  }
  return { source, year, claim, match, title, highlight, end, text, actual, label, displayed: result.raw };
}
