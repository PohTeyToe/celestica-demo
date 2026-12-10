// Builds data/sec-subset.json from public SEC EDGAR data.
// Run: node scripts/fetch-sec.ts
// Sources: the XBRL companyfacts API, the submissions API and each company's latest 10-K.
import { writeFileSync } from "node:fs";

const UA = "account-brief-demo admin@example.com"; // SEC asks automated clients for a contact User-Agent.
const YEARS = 4; // four fiscal years gives three year-over-year growth rates

type Pick = { ticker: string; name: string; cik: number; market: string; revenueTag: string };

const COMPANIES: Pick[] = [
  { ticker: "ENPH", name: "Enphase Energy", cik: 1463101, market: "Industrial and Smart Energy", revenueTag: "RevenueFromContractWithCustomerExcludingAssessedTax" },
  { ticker: "MRCY", name: "Mercury Systems", cik: 1049521, market: "Aerospace and Defense", revenueTag: "Revenues" },
  { ticker: "FORM", name: "FormFactor", cik: 1039399, market: "Semiconductor Capital Equipment", revenueTag: "RevenueFromContractWithCustomerExcludingAssessedTax" },
  { ticker: "RMD", name: "ResMed", cik: 943819, market: "HealthTech", revenueTag: "RevenueFromContractWithCustomerExcludingAssessedTax" },
];

const METRICS: Record<string, (p: Pick) => string> = {
  revenue: (p) => p.revenueTag,
  gross_profit: () => "GrossProfit",
  operating_income: () => "OperatingIncomeLoss",
  net_income: () => "NetIncomeLoss",
  rd_expense: () => "ResearchAndDevelopmentExpense",
};

const pad = (cik: number) => String(cik).padStart(10, "0");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string): Promise<Response> {
  await sleep(250); // stay well under SEC's 10 requests per second
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Encoding": "gzip, deflate" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

type XbrlFact = { start?: string; end: string; val: number; accn: string; fy: number; fp: string; form: string; filed: string };

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

// One value per fiscal year, taken from that year's own 10-K (not a later restatement).
function annualFacts(facts: XbrlFact[]): XbrlFact[] {
  const annual = facts.filter((f) => f.form === "10-K" && f.fp === "FY" && f.start && days(f.start, f.end) > 350 && days(f.start, f.end) < 380);
  const byAccn = new Map<string, XbrlFact[]>();
  for (const f of annual) byAccn.set(f.accn, [...(byAccn.get(f.accn) ?? []), f]);
  const own: XbrlFact[] = [];
  for (const list of byAccn.values()) {
    const latestEnd = list.map((f) => f.end).sort().at(-1)!;
    const f = list.find((x) => x.end === latestEnd)!;
    own.push(f);
  }
  return own.sort((a, b) => a.end.localeCompare(b.end));
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<ix:header>[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8212;|&mdash;/g, ", ").replace(/&#8211;|&ndash;/g, "-")
    .replace(/&#\d+;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n");
}

// Opening paragraphs of Item 1. Business, skipping the table of contents entry.
function businessExcerpt(text: string, maxChars = 1100): string {
  const heads = [...text.matchAll(/item\s*1[.:]?\s*\n?\s*business\b/gi)];
  for (const h of heads) {
    const after = text.slice(h.index! + h[0].length);
    const end = after.search(/item\s*1a[.:]?/i);
    const body = (end > 0 ? after.slice(0, end) : after).trim();
    if (body.length < 1500) continue; // table of contents entry
    const paras = body.split("\n").map((s) => s.trim()).filter((s) => s.length > 120);
    let out = "";
    for (const p of paras) {
      if (out.length + p.length > maxChars && out) break;
      out += (out ? "\n\n" : "") + p;
    }
    if (out.length > maxChars) out = out.slice(0, out.lastIndexOf(". ", maxChars) + 1);
    return out;
  }
  throw new Error("Item 1 Business not found");
}

async function build() {
  const companies = [];
  for (const p of COMPANIES) {
    const cik10 = pad(p.cik);
    const factsUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik10}.json`;
    const subsUrl = `https://data.sec.gov/submissions/CIK${cik10}.json`;
    const cf = await (await get(factsUrl)).json();
    const subs = await (await get(subsUrl)).json();
    const recent = subs.filings.recent;

    const facts: { metric: string; tag: string; fiscalYear: number; periodEnd: string; value: number; unit: "USD"; accession: string }[] = [];
    for (const [metric, tagOf] of Object.entries(METRICS)) {
      const tag = tagOf(p);
      const series = cf.facts["us-gaap"][tag]?.units?.USD as XbrlFact[] | undefined;
      if (!series) throw new Error(`${p.ticker} has no ${tag}`);
      for (const f of annualFacts(series).slice(-YEARS)) {
        facts.push({ metric, tag: `us-gaap:${tag}`, fiscalYear: f.fy, periodEnd: f.end, value: f.val, unit: "USD", accession: f.accn });
      }
    }

    const accessions = [...new Set(facts.map((f) => f.accession))];
    const filings = accessions.map((accn) => {
      const i = recent.accessionNumber.indexOf(accn);
      if (i < 0) throw new Error(`${p.ticker} ${accn} not in recent filings`);
      const folder = `https://www.sec.gov/Archives/edgar/data/${p.cik}/${accn.replace(/-/g, "")}`;
      return {
        accession: accn,
        form: recent.form[i],
        fiscalYear: facts.find((f) => f.accession === accn)!.fiscalYear,
        periodEnd: recent.reportDate[i],
        filed: recent.filingDate[i],
        indexUrl: `${folder}/${accn}-index.htm`,
        documentUrl: `${folder}/${recent.primaryDocument[i]}`,
      };
    }).sort((a, b) => a.fiscalYear - b.fiscalYear);

    const latest = filings.at(-1)!;
    const html = await (await get(latest.documentUrl)).text();
    const excerpt = businessExcerpt(htmlToText(html));

    companies.push({
      ticker: p.ticker,
      name: p.name,
      legalName: subs.name,
      cik: p.cik,
      market: p.market,
      fiscalYearEnd: subs.fiscalYearEnd, // MMDD
      sources: { companyfacts: factsUrl, submissions: subsUrl },
      filings,
      facts,
      excerpts: [{ section: "business", accession: latest.accession, fiscalYear: latest.fiscalYear, url: latest.documentUrl, text: excerpt }],
    });
    console.log(`${p.ticker}: ${facts.length} facts, ${filings.length} filings, excerpt ${excerpt.length} chars`);
  }
  const out = {
    note: "Subset of public SEC EDGAR data saved for a demo. Companies picked by the author for illustration. They are not presented as Celestica accounts or customers.",
    retrieved: new Date().toISOString().slice(0, 10),
    companies,
  };
  writeFileSync(new URL("../data/sec-subset.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
}

await build();
