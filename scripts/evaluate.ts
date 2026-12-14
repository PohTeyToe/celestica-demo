// Checks every saved brief and writes the eval results, the account table CSV and the page data.
// Run: node scripts/evaluate.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBrief, type Report } from "../src/check.ts";
import { derivedValues, latestYear, loadDataset, type Company } from "../src/data.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8");
const ds = loadDataset();
const manifest: { ticker: string; version: string; model: string; startedAt: string; durationMs: number; turns: number; toolCalls: number; prompt: string }[] = JSON.parse(read("runs/manifest.json"));

const VERSIONS = ["v1", "v2"] as const;

// Drop the fact objects from citations to keep the output small; the note says what each resolved to.
const slim = (r: Report) => ({ ...r, citations: r.citations.map(({ facts, ...rest }) => rest) });

function evaluateAll(companies: Company[]) {
  return companies.map((c) => ({
    ticker: c.ticker,
    versions: Object.fromEntries(VERSIONS.map((v) => [v, slim(checkBrief(read(`runs/${c.ticker}/${v}.md`), c))])),
  }));
}

function totals(results: ReturnType<typeof evaluateAll>) {
  return Object.fromEntries(VERSIONS.map((v) => {
    const sums: Record<string, number> = {};
    for (const r of results) for (const [k, n] of Object.entries(r.versions[v].summary)) sums[k] = (sums[k] ?? 0) + n;
    return [v, sums];
  }));
}

const pct = (x: number | undefined) => (x === undefined ? "" : x.toFixed(1));

function tableRow(c: Company, report: Pick<Report, "summary">) {
  const fy = latestYear(c);
  const rev = c.facts.find((f) => f.metric === "revenue" && f.fiscalYear === fy)!;
  const d = derivedValues(c).filter((x) => x.fiscalYear === fy);
  const s = report.summary;
  return {
    ticker: c.ticker,
    company: c.name,
    market: c.market,
    fiscal_year: `FY${fy}`,
    period_end: rev.periodEnd,
    revenue_usd_m: (rev.value / 1e6).toFixed(1),
    revenue_growth_pct: pct(d.find((x) => x.key === "revenue_growth")?.percent),
    gross_margin_pct: pct(d.find((x) => x.key === "gross_margin")?.percent),
    rd_share_of_revenue_pct: pct(d.find((x) => x.key === "rd_share")?.percent),
    brief_figures_verified: `${s.verified} of ${s.figures}`,
    brief_citations_resolved: `${s.citationsResolved} of ${s.citations}`,
    source_10k: c.filings.find((f) => f.fiscalYear === fy)!.documentUrl,
  };
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const results = evaluateAll(ds.companies);
const sum = totals(results);
mkdirSync(join(root, "outputs"), { recursive: true });
mkdirSync(join(root, "public"), { recursive: true });
writeFileSync(join(root, "runs/eval.json"), JSON.stringify({ totals: sum, results }, null, 2) + "\n");

const rows = ds.companies.map((c,i) => tableRow(c, results[i].versions.v2));
const header = Object.keys(rows[0]);
const csv = [header.join(","), ...rows.map((r) => header.map((h) => csvCell(String(r[h as keyof typeof r]))).join(","))].join("\n") + "\n";
writeFileSync(join(root, "outputs/account-table.csv"), csv);
writeFileSync(join(root, "public/account-table.csv"), csv);

// Latest fiscal year a brief gives a figure for, to spot briefs written from stale memory.
const yearsQuoted = (text: string) => [...text.matchAll(/FY\s?(\d{4})/g)].map((m) => Number(m[1]));

function pageData(companies: Company[], results: ReturnType<typeof evaluateAll>, retrieved: string) {
  const runs = manifest.filter(m => companies.some(c => c.ticker === m.ticker));
  return {
    retrieved,
    ranAt: runs.map(m => m.startedAt).sort()[0].slice(0, 10),
    model: [...new Set(runs.map(m => m.model))].join(", "),
    totals: totals(results),
    table: companies.map((c,i) => tableRow(c, results[i].versions.v2)),
    companies: companies.map((c) => {
      const r = results.find((x) => x.ticker === c.ticker)!;
      return {
        ticker: c.ticker,
        name: c.name,
        market: c.market,
        sources: c.sources,
        filings: c.filings,
        excerpt: c.excerpts[0],
        latestFiscalYear: latestYear(c),
        briefs: Object.fromEntries(VERSIONS.map((v) => {
          const m = manifest.find((x) => x.ticker === c.ticker && x.version === v)!;
          return [v, {
            text: read(`runs/${c.ticker}/${v}.md`),
            latestYearQuoted: Math.max(...yearsQuoted(r.versions[v].figures.map((f) => f.context).join(" "))),
            report: r.versions[v],
            run: { model: m.model, startedAt: m.startedAt, durationMs: m.durationMs, turns: m.turns },
            prompt: m.prompt,
            toolCalls: v === "v2" ? JSON.parse(read(`runs/${c.ticker}/v2.tool-calls.json`)) : [],
          }];
        })),
      };
    }),
  };
}
const site = pageData(ds.companies, results, ds.retrieved);
writeFileSync(join(root, "public/experiment.json"), JSON.stringify(site) + "\n");

// A separate run, over different saved snapshots. Never add these rows to
// the four-account CSV, the original score file or the original totals.
const followup = ["CLS","LAZR","ANET"].map(ticker =>
  JSON.parse(read(`public/snapshot/${ticker}.json`)).company as Company & { fetchedAt: string });
const extra = evaluateAll(followup);
const second = pageData(followup, extra, followup.map(c => c.fetchedAt).sort().at(-1)!);
writeFileSync(join(root, "public/follow-up.json"), JSON.stringify(second) + "\n");
writeFileSync(join(root, "runs/eval-" + second.ranAt + ".json"),
  JSON.stringify({ totals: second.totals, results: extra }, null, 2) + "\n");

for (const run of [site, second]) for (const v of VERSIONS) {
  const t = run.totals[v];
  console.log(`${run.ranAt} ${v}: ${t.figures} figures, ${t.verified} verified, ${t.wrong} wrong, ${t.unsupported} unsupported; citations ${t.citationsResolved}/${t.citations} resolved`);
}
