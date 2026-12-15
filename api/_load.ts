// Loading one company and its 10-K manufacturer mentions from SEC. Shared by the JSON routes and the MCP route.
import { companyFactsUrl, filingFolder, findMentions, htmlToText, reduceCompany, submissionsUrl, TICKER_RE, type LiveCompany, type Mention, type Submissions } from "../src/edgar.ts";
import { filingScopes, savedScopes } from "../src/filing-scopes.ts";
import { EXAMPLES } from "../src/examples.ts";
import { HttpError, secFetch } from "./_sec.ts";

export type TickerRow = { cik_str: number; ticker: string; title: string };

export const tickerUrl = "https://www.sec.gov/files/company_tickers.json";

export async function resolveCik(ticker: string): Promise<number> {
  const all: Record<string, TickerRow> = await secFetch(tickerUrl);
  const t = ticker.toUpperCase().replace(".", "-");
  const row = Object.values(all).find((r) => r.ticker === t);
  if (row) return row.cik_str;
  // SEC's ticker list drops delisted names (Luminar); the page's examples keep their CIK.
  const example = EXAMPLES.find((e) => e.ticker === t);
  if (example) return example.cik;
  throw new HttpError(404, `No SEC filer with ticker ${ticker}`);
}

export async function loadCompany(input: { ticker?: string; cik?: string | number }): Promise<LiveCompany> {
  const ticker = String(input.ticker ?? "").trim().toUpperCase();
  const cikText = String(input.cik ?? "").trim();
  let cik: number;
  if (/^\d{1,10}$/.test(cikText)) cik = Number(cikText);
  else if (TICKER_RE.test(ticker)) cik = await resolveCik(ticker);
  else throw new HttpError(400, "Give a ticker like CLS");
  const [cf, subs] = await Promise.all([secFetch(companyFactsUrl(cik)), secFetch(submissionsUrl(cik))]);
  const company = reduceCompany(cf, subs);
  // Apply the editorial market assignment only to the corresponding SEC filer.
  const example = EXAMPLES.find(e => e.cik === company.cik);
  if (example) {
    company.ticker = example.ticker;
    company.name = example.name;
    if (example.segment) {
      company.segment = example.segment;
      company.market = example.segment.label;
      company.segmentNote = "our pick";
    }
  } else if (ticker && !cikText) company.ticker = ticker;
  if (!company.facts.some((f) => f.metric === "revenue")) throw new HttpError(422, `${company.legalName} has no US GAAP revenue in a 10-K. Foreign filers (20-F, 40-F) and funds are out of scope.`);
  const filing = company.latest10K;
  if (filing) {
    try {
      const doc = filing.documentUrl.split("/").at(-1)!;
      company.businessNames = savedScopes[filing.accession] ?? (await loadMentions(cik,filing.accession,doc)).scopes;
    } catch (error) {
      // The optional document scan can fail independently of companyfacts.
      if (!(error instanceof HttpError)) throw error;
      company.businessNames = [];
    }
  }
  return company;
}

// Mentions per filing document, cached by URL. The filer's name (used only to drop self-mentions)
// comes from SEC's own submissions record, never from the caller.
type Scan = { url: string; mentions: Mention[]; scopes: string[] };
const mentionCache = new Map<string, { at: number; scan: Scan }>();

export async function loadMentions(cik: number, accession: string, doc: string): Promise<Scan> {
  const url = `${filingFolder(cik, accession)}/${doc}`;
  const hit = mentionCache.get(url);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.scan;
  const [subs, html]: [Submissions, string] = await Promise.all([secFetch(submissionsUrl(cik)), secFetch(url, "text")]);
  const text = htmlToText(html);
  const scan = {url, mentions:findMentions(text, subs.name ?? ""), scopes:filingScopes(html,text)};
  if (mentionCache.size >= 50) mentionCache.delete(mentionCache.keys().next().value!);
  mentionCache.set(url, { at: Date.now(), scan });
  return scan;
}
