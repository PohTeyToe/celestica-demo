// Loads the saved SEC subset and computes the ratios a brief is allowed to quote.
import { readFileSync } from "node:fs";

export type Metric = "revenue" | "gross_profit" | "operating_income" | "net_income" | "rd_expense";

export type Fact = {
  metric: Metric;
  tag: string; // e.g. us-gaap:GrossProfit
  fiscalYear: number;
  periodEnd: string;
  value: number; // USD
  unit: "USD";
  accession: string;
};

export type Filing = { accession: string; form: string; fiscalYear: number; periodEnd: string; filed: string; indexUrl: string; documentUrl: string };
export type Excerpt = { section: "business"; accession: string; fiscalYear: number; url: string; text: string };

export type Company = {
  ticker: string;
  name: string;
  legalName: string;
  cik: number;
  market: string;
  fiscalYearEnd: string;
  sources: { companyfacts: string; submissions: string };
  filings: Filing[];
  facts: Fact[];
  excerpts: Excerpt[];
};

export type Dataset = { note: string; retrieved: string; companies: Company[] };

export const METRIC_LABELS: Record<Metric, string> = {
  revenue: "Revenue",
  gross_profit: "Gross profit",
  operating_income: "Operating income (loss)",
  net_income: "Net income (loss)",
  rd_expense: "R&D expense",
};

export const DATA_PATH = new URL("../data/sec-subset.json", import.meta.url);

export function loadDataset(path: URL | string = DATA_PATH): Dataset {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function findCompany(ds: Dataset, ticker: string): Company | undefined {
  return ds.companies.find((c) => c.ticker === ticker.trim().toUpperCase());
}

export function citationFor(f: Fact): string {
  return `[FY${f.fiscalYear}, ${f.tag}, ${f.accession}]`;
}

export function excerptCitation(e: Excerpt): string {
  return `[10-K ${e.accession}, Item 1]`;
}

export type Derived = {
  key: string; // e.g. revenue_growth, gross_margin, rd_share
  label: string;
  fiscalYear: number;
  percent: number;
  inputs: Fact[];
};

const fact = (c: Company, m: Metric, fy: number) => c.facts.find((f) => f.metric === m && f.fiscalYear === fy);

// Every percentage a brief could fairly quote: year-over-year change of each metric,
// and each metric as a share of revenue (gross margin, operating margin, net margin, R&D share).
export function derivedValues(c: Company): Derived[] {
  const out: Derived[] = [];
  const years = [...new Set(c.facts.map((f) => f.fiscalYear))].sort();
  const metrics = Object.keys(METRIC_LABELS) as Metric[];
  const shareNames: Partial<Record<Metric, [string, string]>> = {
    gross_profit: ["gross_margin", "Gross margin"],
    operating_income: ["operating_margin", "Operating margin"],
    net_income: ["net_margin", "Net margin"],
    rd_expense: ["rd_share", "R&D as share of revenue"],
  };
  for (const fy of years) {
    const rev = fact(c, "revenue", fy);
    for (const m of metrics) {
      const cur = fact(c, m, fy);
      const prev = fact(c, m, fy - 1);
      if (cur && prev && prev.value !== 0) {
        out.push({ key: `${m}_growth`, label: `${METRIC_LABELS[m]} change vs prior year`, fiscalYear: fy, percent: ((cur.value - prev.value) / Math.abs(prev.value)) * 100, inputs: [cur, prev] });
      }
      const share = shareNames[m];
      if (share && cur && rev) {
        out.push({ key: share[0], label: share[1], fiscalYear: fy, percent: (cur.value / rev.value) * 100, inputs: [cur, rev] });
      }
    }
  }
  return out;
}

export function latestYear(c: Company): number {
  return Math.max(...c.facts.map((f) => f.fiscalYear));
}
