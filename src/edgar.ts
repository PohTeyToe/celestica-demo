// Turns SEC EDGAR's public JSON into the cells a brief may quote. Pure code: the API routes and the
// snapshot script fetch, this file decides. Runs in Node and in the browser.
import type { Company, Fact, Filing, Metric } from "./model.ts";

export const SEC_USER_AGENT = "account-brief-demo admin@example.com"; // SEC asks automated clients for a contact User-Agent; generic on purpose.

// Tags tried per metric, in order. The tag whose 10-K series reaches the latest period wins.
export const METRIC_TAGS: Record<Metric, string[]> = {
  revenue: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueGoodsNet"],
  gross_profit: ["GrossProfit"],
  operating_income: ["OperatingIncomeLoss"],
  net_income: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  rd_expense: ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  inventory: ["InventoryNet"],
};
const PART_ONLY = new Set(["SalesRevenueGoodsNet"]);
const INSTANT: Partial<Record<Metric, true>> = { inventory: true };

export const YEARS_KEPT = 6;

export type XbrlFact = { start?: string; end: string; val: number; accn: string; fy: number | null; fp: string | null; form: string; filed: string };
export type CompanyFacts = { cik: number; entityName: string; facts: Record<string, Record<string, { units?: Record<string, XbrlFact[]> }>> };
export type Submissions = {
  cik: string;
  name: string;
  tickers?: string[];
  sic?: string;
  sicDescription?: string;
  fiscalYearEnd?: string;
  filings: { recent: { accessionNumber: string[]; form: string[]; reportDate: string[]; filingDate: string[]; primaryDocument: string[] } };
};

/** The live company: the checker's Company plus what the page shows about it. */
export type LiveCompany = Company & {
  sic: string;
  sicDescription: string;
  segment: Segment;
  segmentNote: string; // where the segment came from, shown beside it
  latest10K: Filing | null;
  fetchedAt: string;
};

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

// One value per fiscal year, taken from that year's own 10-K (not a later restatement and not a
// prior-year comparative): a fact counts only when its period ends on the date its 10-K reports.
// Durations must be about a year; instants need no start. A 10-K whose period can't be told is
// dropped. Without a period-end lookup (unit tests of the shape), the latest
// period in each 10-K is used.
export function annualFacts(series: XbrlFact[], instant = false, reportEnd?: (accn: string) => string | undefined): XbrlFact[] {
  const annual = series.filter((f) => f.form === "10-K" && f.fp === "FY" && (instant ? !f.start : !!f.start && days(f.start, f.end) > 350 && days(f.start, f.end) < 380));
  const byAccn = new Map<string, XbrlFact[]>();
  for (const f of annual) byAccn.set(f.accn, [...(byAccn.get(f.accn) ?? []), f]);
  const own: XbrlFact[] = [];
  for (const [accn, list] of byAccn) {
    const end = reportEnd ? reportEnd(accn) : list.map((f) => f.end).sort().at(-1);
    if (!end) continue;
    const hit = list.find((x) => x.end === end);
    if (hit) own.push(hit);
  }
  // Two 10-Ks for the same period (a re-filed report): keep the first filed.
  const byEnd = new Map<string, XbrlFact>();
  for (const f of own.sort((a, b) => a.filed.localeCompare(b.filed))) if (!byEnd.has(f.end)) byEnd.set(f.end, f);
  return [...byEnd.values()].sort((a, b) => a.end.localeCompare(b.end));
}

// Fiscal year label for a period: EDGAR's fy when it is unique across the series, else the period end's year.
function labelYears(series: XbrlFact[]): number[] {
  const fys = series.map((f) => f.fy ?? Number(f.end.slice(0, 4)));
  const unique = new Set(fys).size === fys.length;
  return unique ? fys : series.map((f) => Number(f.end.slice(0, 4)));
}

// The tag whose series reaches the latest period wins; on a tie, the order in METRIC_TAGS decides
// (so tax-exclusive revenue beats tax-inclusive). A part-only tag (goods-only sales) is used only
// when the company tags no total at all.
export function pickSeries(cf: CompanyFacts, metric: Metric, reportEnd?: (accn: string) => string | undefined): { tag: string; series: XbrlFact[] } | null {
  const gaap = cf.facts["us-gaap"] ?? {};
  let best: { tag: string; series: XbrlFact[] } | null = null;
  const tags = METRIC_TAGS[metric];
  const totals = tags.filter((t) => !PART_ONLY.has(t) && gaap[t]?.units?.USD);
  for (const tag of totals.length ? totals : tags) {
    const usd = gaap[tag]?.units?.USD;
    if (!usd) continue;
    const series = annualFacts(usd, !!INSTANT[metric], reportEnd);
    if (!series.length) continue;
    const last = series.at(-1)!;
    const bestLast = best?.series.at(-1);
    if (!bestLast || last.end > bestLast.end) best = { tag, series };
  }
  return best;
}

// The period each 10-K reports: from the submissions index, else the latest period end any of its facts carry.
export function reportEnds(cf: CompanyFacts, subs: Submissions): (accn: string) => string | undefined {
  const indexed = new Map<string, string>();
  const r = subs.filings.recent;
  r.accessionNumber.forEach((a, i) => { if (/^10-K/.test(r.form[i]) && r.reportDate[i]) indexed.set(a, r.reportDate[i]); });
  // Heavy filers keep only their newest 10-Ks in the index. For older ones, the latest period in the
  // filing is its own only if it ended within 300 days of the filing date (a comparative ends a year earlier).
  const latest = new Map<string, XbrlFact>();
  for (const concept of Object.values(cf.facts["us-gaap"] ?? {})) {
    for (const f of concept.units?.USD ?? []) if (f.form === "10-K" && f.end > (latest.get(f.accn)?.end ?? "")) latest.set(f.accn, f);
  }
  return (accn) => {
    if (indexed.has(accn)) return indexed.get(accn);
    const f = latest.get(accn);
    return f && days(f.end, f.filed) < 300 ? f.end : undefined;
  };
}

const pad = (cik: number) => String(cik).padStart(10, "0");
export const companyFactsUrl = (cik: number) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`;
export const submissionsUrl = (cik: number) => `https://data.sec.gov/submissions/CIK${pad(cik)}.json`;
export const conceptUrl = (cik: number, tag: string) => `https://data.sec.gov/api/xbrl/companyconcept/CIK${pad(cik)}/us-gaap/${tag.replace(/^us-gaap:/, "")}.json`;

export function filingFolder(cik: number, accession: string) {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}`;
}

export function reduceCompany(cf: CompanyFacts, subs: Submissions, fetchedAt = new Date().toISOString()): LiveCompany {
  const cik = Number(subs.cik ?? cf.cik);
  const reportEnd = reportEnds(cf, subs);
  // Revenue fixes the fiscal years; other metrics join on the same period ends.
  const rev = pickSeries(cf, "revenue", reportEnd);
  const facts: Fact[] = [];
  const yearByEnd = new Map<string, number>();
  if (rev) {
    const series = rev.series.slice(-YEARS_KEPT);
    const fys = labelYears(series);
    series.forEach((f, i) => yearByEnd.set(f.end, fys[i]));
  }
  for (const metric of Object.keys(METRIC_TAGS) as Metric[]) {
    const pick = pickSeries(cf, metric, reportEnd);
    if (!pick) continue;
    for (const f of pick.series) {
      const fy = yearByEnd.get(f.end);
      if (fy === undefined) continue; // only years revenue has, so ratios line up
      facts.push({ metric, tag: `us-gaap:${pick.tag}`, fiscalYear: fy, periodEnd: f.end, value: f.val, unit: "USD", accession: f.accn });
    }
  }

  const recent = subs.filings.recent;
  const filings: Filing[] = [...new Set(facts.map((f) => f.accession))].map((accn) => {
    const i = recent.accessionNumber.indexOf(accn);
    const folder = filingFolder(cik, accn);
    const fact = facts.find((f) => f.accession === accn)!;
    return {
      accession: accn,
      form: i >= 0 ? recent.form[i] : "10-K",
      fiscalYear: fact.fiscalYear,
      periodEnd: i >= 0 ? recent.reportDate[i] : fact.periodEnd,
      filed: i >= 0 ? recent.filingDate[i] : "",
      indexUrl: `${folder}/${accn}-index.htm`,
      documentUrl: i >= 0 ? `${folder}/${recent.primaryDocument[i]}` : `${folder}/${accn}-index.htm`,
    };
  }).sort((a, b) => a.fiscalYear - b.fiscalYear);

  // Latest original 10-K on file, for the text scan (may be newer than the last XBRL year).
  const k = recent.form.findIndex((f) => f === "10-K");
  const latest10K: Filing | null = k < 0 ? null : {
    accession: recent.accessionNumber[k],
    form: "10-K",
    fiscalYear: yearByEnd.get(recent.reportDate[k]) ?? Number(recent.reportDate[k].slice(0, 4)),
    periodEnd: recent.reportDate[k],
    filed: recent.filingDate[k],
    indexUrl: `${filingFolder(cik, recent.accessionNumber[k])}/${recent.accessionNumber[k]}-index.htm`,
    documentUrl: `${filingFolder(cik, recent.accessionNumber[k])}/${recent.primaryDocument[k]}`,
  };

  const sic = subs.sic ?? "";
  return {
    ticker: subs.tickers?.[0] ?? "",
    name: shortName(subs.name ?? cf.entityName),
    legalName: subs.name ?? cf.entityName,
    cik,
    market: segmentFor(sic).label,
    fiscalYearEnd: subs.fiscalYearEnd ?? "",
    sources: { companyfacts: companyFactsUrl(cik), submissions: submissionsUrl(cik) },
    filings,
    facts,
    excerpts: [],
    sic,
    sicDescription: subs.sicDescription ?? "",
    segment: segmentFor(sic),
    segmentNote: `our map from SEC code ${sic || "none"}`,
    latest10K,
    fetchedAt,
  };
}

// "ARISTA NETWORKS, INC." -> "Arista Networks"
export function shortName(legal: string): string {
  const base = legal.replace(/\/[A-Z]{2}\/?$/, "").replace(/\s*&\s*co\.?$/i, "").replace(/[,.]?\s+(inc|corp|corporation|co|ltd|limited|plc|holdings|lp|llc|n\.?v|s\.?a|ag|company)\.?$/i, "").replace(/[,.]?\s+(inc|corp|corporation|ltd|holdings)\.?$/i, "").trim();
  if (base !== base.toUpperCase()) return base;
  return base.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bAnd\b/g, "and");
}

// Our own mapping from SEC industry code to the Celestica segment and market a seller would file
// the account under. A rough first sort, labelled as ours on the page.
export type Segment = { code: "ATS" | "CCS" | "EMS peer" | "Other"; label: string };
const SIC_SEGMENTS: [RegExp, Segment][] = [
  [/^(3672|3679)$/, { code: "EMS peer", label: "Electronics manufacturer" }],
  [/^(3812|3721|3724|3728|3760|3761|3764|3769|3795)$/, { code: "ATS", label: "ATS: Aerospace and Defense" }],
  [/^(3559|3825|3826|3827|3829|3823)$/, { code: "ATS", label: "ATS: Semiconductor Capital Equipment" }],
  [/^(3841|3842|3843|3844|3845|3851|8071)$/, { code: "ATS", label: "ATS: HealthTech" }],
  [/^(3510|3511|3519|3530|3531|3540|3560|3561|3562|3564|3569|3580|3585|3590|3612|3613|3620|3621|3630|3640|3690|3714|3711|4911|4931|4991)$/, { code: "ATS", label: "ATS: Industrial and Smart Energy" }],
  [/^(3570|3571|3572|3575|3576|3577|3578|3661|3663|3669)$/, { code: "CCS", label: "CCS: Computing, storage and networking hardware" }],
  [/^(7370|7371|7372|7373|7374)$/, { code: "CCS", label: "CCS if it runs data centers (software and cloud)" }],
  [/^(3674)$/, { code: "Other", label: "Semiconductors: CCS or ATS, depends on product" }],
];
export function segmentFor(sic: string): Segment {
  return SIC_SEGMENTS.find(([re]) => re.test(sic))?.[1] ?? { code: "Other", label: "Outside Celestica's named markets" };
}

// --- Contract manufacturers named in a 10-K ---------------------------------------------------

// Names a seller cares about. Case-sensitive and anchored so common words ("flex", "benchmark") don't match.
export const MANUFACTURERS: { name: string; re: RegExp }[] = [
  { name: "Celestica", re: /\bCelestica\b/ },
  { name: "Jabil", re: /\bJabil\b/ },
  { name: "Flex", re: /\bFlex(?: Ltd\.?)?(?![\w-])(?! (?:Power|Logix|Pod|Fuel))/ },
  { name: "Sanmina", re: /\bSanmina\b/ },
  { name: "Foxconn", re: /\b(?:Foxconn|Hon Hai)\b/ },
  { name: "Fabrinet", re: /\bFabrinet\b/ },
  { name: "Benchmark", re: /\bBenchmark Electronics\b/ },
  { name: "Plexus", re: /\bPlexus Corp/ },
  { name: "Kimball Electronics", re: /\bKimball Electronics\b/ },
  { name: "Wistron", re: /\bWistron\b/ },
  { name: "Quanta Computer", re: /\bQuanta Computer\b/ },
  { name: "Pegatron", re: /\bPegatron\b/ },
  { name: "Inventec", re: /\bInventec\b/ },
  { name: "Compal", re: /\bCompal\b/ },
];

export type Role = "relationship change" | "supply chain" | "competitor" | "peer group" | "people link" | "mention";
export type Mention = { name: string; role: Role; sentences: { text: string; role: Role }[]; count: number };

// Keyword rules, in order. Shown on the page as a rough tag next to the sentence itself.
export function roleOf(sentence: string): Role {
  if (/\b(notice of (termination|non-renewal)|terminated|wound down|transitioned away|no longer|ended (our|its|the)|exited|ceased)\b/i.test(sentence)) return "relationship change";
  if (/\bcompet/i.test(sentence)) return "competitor";
  if (/\b(peer group|performance graph|total (stockholder|shareholder) return)\b/i.test(sentence)) return "peer group";
  if (/\b(director|board|chair(man|woman)?|served|serves|officer|president|executive|career|previously|prior to)\b/i.test(sentence)) return "people link";
  if (/\b(manufactur\w*|assembl\w*|suppl\w*|contract\w*|produc\w*|outsourc\w*|EMS|ODM|vendors?|sourc\w*|build\w*|facility|factory)\b/i.test(sentence)) return "supply chain";
  return "mention";
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<ix:header>[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<\/(p|div|tr|li|h\d|td)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;|&#x2019;/gi, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;|&#x201[cd];/gi, '"')
    .replace(/&#8212;|&mdash;|&#x2014;/gi, ", ").replace(/&#8211;|&ndash;|&#x2013;/gi, "-")
    .replace(/&#\d+;|&#x[0-9a-f]+;|&[a-z]+;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n");
}

function sentencesOf(text: string): string[] {
  // Rejoin a sentence the HTML broke across lines: a line with no end mark followed by a lowercase
  // start, or a line ending mid-phrase followed by a manufacturer's name ("We no longer use" +
  // "Celestica for..."), so a negation is never cut off the sentence it belongs to.
  const midPhrase = (l: string) => /(\s[a-z]+|,)$/.test(l);
  const startsWithName = (l: string) => MANUFACTURERS.some((m) => l.search(m.re) === 0);
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const prev = lines.at(-1);
    if (prev && line && !/[.!?:;]["')\]\u201d]?$/.test(prev) && (/^[a-z]/.test(line) || (midPhrase(prev) && startsWithName(line)))) lines[lines.length - 1] = `${prev} ${line}`;
    else lines.push(line);
  }
  return lines.flatMap((line) => line.split(/(?<=[.!?])(?!(?<=\bCo\.)\s+(?:Ltd|Limited)\b)\s+(?=[A-Z(])/)).map((s) => s.trim()).filter((s) => s.length > 20 && /^["'(\u201c]?[A-Z0-9$]/.test(s) && /[.!?]["')\]\u201d]?$/.test(s)); // whole sentences only, no line-break fragments
}

/**
 * Each manufacturer the text names, other than the filer itself, with its most telling sentences.
 * A name found only outside a whole sentence (a table cell, a list split by the HTML) still shows,
 * as a plain excerpt tagged "mention", so "none found" is only said when the name is truly absent.
 */
export function findMentions(text: string, filerName: string): Mention[] {
  const sentences = sentencesOf(text);
  const rank: Record<Role, number> = { "relationship change": 0, "supply chain": 1, competitor: 2, "peer group": 3, "people link": 4, mention: 5 };
  const out: Mention[] = [];
  for (const m of MANUFACTURERS) {
    if (new RegExp(m.re.source, "i").test(filerName)) continue; // the filer naming itself
    const hits = [...new Set(sentences.filter((s) => m.re.test(s) && s.length < 900))];
    const total = [...text.matchAll(new RegExp(m.re.source, "g"))].length;
    if (!total) continue;
    let ranked = hits.map((t) => ({ text: t, role: roleOf(t) })).sort((a, b) => rank[a.role] - rank[b.role] || a.text.length - b.text.length);
    if (!ranked.length) {
      const at = text.search(m.re);
      const excerpt = text.slice(Math.max(0, at - 160), at + 160).replace(/\s+/g, " ").trim();
      ranked = [{ text: `...${excerpt}...`, role: "mention" }];
    }
    out.push({ name: m.name, role: ranked[0].role, sentences: ranked.slice(0, 3), count: total });
  }
  return out.sort((a, b) => rank[a.role] - rank[b.role] || b.count - a.count);
}

// Inputs the API accepts, checked before anything is fetched.
export const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;
export const ACCESSION_RE = /^\d{10}-\d{2}-\d{6}$/;
export const DOC_RE = /^[\w.\-]{1,120}\.html?$/i;
