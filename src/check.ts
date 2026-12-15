// Checks every number in a brief against the saved SEC filing data. Plain code, no model involved.
//
// Tolerance: a written figure matches when it equals the filing value rounded OR truncated to the
// digits shown. "$1.33B" matches $1,330,383,000; "$102M" matches $102,658,000 (truncated);
// "10.7%" matches a computed 10.72%. A written minus sign must match the filing's sign; unsigned
// figures compare by size, so "net loss of $29.7M" matches -29,700,000.
import { derivedValues, METRIC_LABELS, type Company, type Derived, type Fact, type Metric } from "./model.ts";

export type FigureKind = "money" | "percent" | "number";
export type Status = "verified" | "wrong" | "unsupported";
export type CitationStatus = "resolved" | "partial" | "broken";

export type Citation = { raw: string; start: number; end: number; status: CitationStatus; facts: Fact[]; excerpt: boolean; note: string };

export type Figure = {
  raw: string; // the number as written, e.g. "$1.33B"
  start: number; // offsets into the brief text
  end: number;
  kind: FigureKind;
  value: number; // USD for money, percent points for percent
  context: string; // the sentence it sits in, citations removed
  status: Status;
  matched?: string; // what it matched, e.g. "FY2024 Revenue $1,330.4M"
  expected?: string; // for wrong figures: what the filing says
  offByPercent?: number; // for wrong figures with one expected value: relative gap
  cited: boolean;
  citationBacked: boolean; // a resolved citation points at the very fact(s) behind the number
};

export type Report = {
  figures: Figure[];
  citations: Citation[];
  summary: {
    figures: number;
    verified: number;
    wrong: number;
    unsupported: number;
    cited: number;
    citationBacked: number;
    citations: number;
    citationsResolved: number;
    citationsPartial: number;
    citationsBroken: number;
  };
};

const ACCN = /\d{10}-\d{2}-\d{6}/;
export const CITATION = /\[[^\][]*?\d{10}-\d{2}-\d{6}[^\][]*?\]/g;
const SCALE: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, mn: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12, t: 1e12 };
const MONTH = /(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*$/i;

// sign, dollar, digits, optional decimals, optional scale word, optional percent.
// Accounting parentheses mean negative for money only: "$(19.6)M" and "($19.6M)". "(28.5%)" is just an aside.
const NUMBER = /(?<![\w.,$\-−(])([-−+]?)(\(?)\s?(\$?)\s?(\(?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\)?)(?:\s?(thousand|million|billion|trillion|bn|mn|[KMBT])(?![A-Za-z]))?(\)?)(\s?%|\s?percent\b)?(?![\w\-])/g;

export const METRIC_WORDS: [Metric, RegExp][] = [
  ["revenue", /\b(revenue|sales|top line)/i],
  ["gross_profit", /\bgross (profit|margin)/i],
  ["operating_income", /\boperating (income|loss|profit|margin)/i],
  ["net_income", /\bnet (income|loss|profit|margin|earnings)/i],
  ["rd_expense", /\b(R&D|research and development|R\s?and\s?D)\b/i],
  ["capex", /\b(capex|capital (spending|expenditures?|spend))/i],
  ["inventory", /\binventor(y|ies)\b/i],
];
const GROWTH_WORDS = /(?<![-\w])(growth|grew|grow|change|changed|decline[ds]?|fell|fall|down|drop(ped)?|decrease[ds]?|increase[ds]?|rose|up|y\/y|yoy|year[- ]over[- ]year)(?![-\w])/i;
export const COMPARATOR = /\b(under|below|less than|more than|over|above|at least|exceed(?:ed|s|ing)?)\s*$/i;

// One bracket can hold several sources separated by ";". A source resolves when it pins down exactly one
// saved fact: fiscal year + accession + an XBRL tag (or a plain metric name such as "revenue").
export function parseCitation(raw: string, c: Company): Omit<Citation, "start" | "end"> {
  const accession = raw.match(ACCN)![0];
  if (/10-K/i.test(raw) && /item\s*1\b/i.test(raw)) {
    return c.excerpts.some((e) => e.accession === accession)
      ? { raw, status: "resolved", facts: [], excerpt: true, note: "10-K Item 1 excerpt" }
      : { raw, status: "broken", facts: [], excerpt: true, note: `no saved excerpt from ${accession}` };
  }
  const fy = Number(raw.match(/FY\s?(\d{4})/i)?.[1] ?? NaN);
  const inFiling = c.facts.filter((f) => f.accession === accession && (Number.isNaN(fy) || f.fiscalYear === fy));
  if (inFiling.length === 0) {
    const known = c.facts.some((f) => f.accession === accession);
    return { raw, status: "broken", facts: [], excerpt: false, note: known ? `FY${fy} is not the year that filing reports` : `accession ${accession} is not in the saved data` };
  }
  const rest = raw.replace(ACCN, " ").replace(/FY\s?\d{4}/i, " ");
  const tag = rest.match(/(?:us-gaap:)?([A-Z][A-Za-z]{3,})/)?.[1];
  let hits = tag ? inFiling.filter((f) => f.tag.endsWith(tag)) : [];
  if (hits.length !== 1) {
    const named = METRIC_WORDS.filter(([, re]) => re.test(rest)).map(([m]) => m);
    if (named.length === 1) hits = inFiling.filter((f) => f.metric === named[0]);
  }
  if (hits.length === 1 && !Number.isNaN(fy)) return { raw, status: "resolved", facts: hits, excerpt: false, note: `${hits[0].tag} FY${fy}` };
  return { raw, status: "partial", facts: [], excerpt: false, note: "names the filing but not which figure in it" };
}

function findCitations(text: string, c: Company): Citation[] {
  return [...text.matchAll(CITATION)].flatMap((m) =>
    m[0].slice(1, -1).split(";").filter((part) => ACCN.test(part)).map((part) => ({
      ...parseCitation(part.trim(), c),
      start: m.index!,
      end: m.index! + m[0].length,
    })),
  );
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

// Does the true value, shown at the writer's precision, equal what was written?
// decimals can be negative: "$1.33B" is precise to 10^7 dollars, so decimals = -7.
export function matchesAtPrecision(written: number, actual: number, decimals: number, explicitSign: boolean): boolean {
  if (!Number.isFinite(written) || !Number.isFinite(actual)) return false;
  // Keep at least one significant digit. A scale choice must never erase the whole amount.
  if (written === 0 || actual === 0) return written === actual;
  if (explicitSign && Math.sign(written) !== Math.sign(actual)) return false;
  const k = 10 ** decimals;
  const w = Math.round(Math.abs(written) * k);
  const a = Math.abs(actual) * k;
  return w > 0 && Number.isSafeInteger(w) && (Math.round(a) === w || Math.trunc(a + 1e-9) === w);
}

const fmtMoney = (v: number) => `${v < 0 ? "-" : ""}$${(Math.abs(v) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
export const describeFact = (f: Fact) => `FY${f.fiscalYear} ${METRIC_LABELS[f.metric]} ${fmtMoney(f.value)}`;
// Increase precision for small, nonzero results such as Mercury's operating margin.
export function decimal(value: number, places = 1) {
  while (value !== 0 && places < 15 && Number(value.toFixed(places)) === 0) places++;
  return value.toFixed(places);
}
export const describeDerived = (d: Derived) => `FY${d.fiscalYear} ${d.label} ${decimal(d.percent)}%`;

export type Parsed = { raw: string; start: number; end: number; kind: FigureKind; value: number; decimals: number; explicitSign: boolean; comparator?: string };

// Every checkable number in a stretch of text (citations already blanked out).
export function extractNumbers(text: string, offset = 0): Parsed[] {
  const out: Parsed[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const [raw, sign, openOut, dollar, openIn, int, frac = "", closeIn, scaleWord, closeOut, pct] = m;
    const before = text.slice(0, m.index);
    const digits = Number(int.replace(/,/g, "") + frac);
    const isPlainYear = !dollar && !pct && !scaleWord && !frac && /^(19|20)\d{2}$/.test(int);
    if (isPlainYear) continue;
    if (!dollar && !pct && !scaleWord && MONTH.test(before)) continue; // "December 31"
    if (/item\s*$/i.test(before)) continue; // "Item 1"
    if (!dollar && !pct && !scaleWord && /\b[A-Z]{2,}[\s/-]?$/.test(before)) continue; // identifiers such as "ISO 13485"
    if (/^\s*$/.test(before.slice(before.lastIndexOf("\n") + 1)) && /^\d+\.\s/.test(text.slice(m.index!))) continue; // numbered list marker
    const accountingNegative = !!dollar && !pct && !!(openOut || openIn) && !!(closeIn || closeOut);
    // Only a balanced accounting amount owns its parentheses. A closing
    // aside after a number belongs to the sentence, outside the label.
    const label = accountingNegative
      ? raw.trim().slice(0,closeIn && closeOut ? -1 : undefined)
      : raw.trim().replace(/^\(|\)+$/g,"").trim();
    const start = offset + m.index! + raw.indexOf(label);
    const neg = sign === "-" || sign === "−" || accountingNegative;
    const decimals = frac.length > 0 ? frac.length - 1 : 0;
    let kind: FigureKind = "number";
    let value = digits;
    let dec = decimals;
    if (pct) kind = "percent";
    else if (dollar) kind = "money";
    if (scaleWord && !pct) {
      const s = SCALE[scaleWord.toLowerCase()];
      value = digits * s;
      dec = decimals - Math.log10(s); // precision in units: "$1.33B" is precise to 1e7
    }
    const comparator = before.match(COMPARATOR)?.[1].toLowerCase();
    out.push({ raw: label, start, end: start + label.length, kind, value: neg ? -value : value, decimals: dec, explicitSign: neg || sign === "+", comparator });
  }
  return out;
}

export function yearsIn(text: string): number[] {
  return [...new Set([...text.matchAll(/(?<![\d-])(?:FY\s?|fiscal (?:year )?)?((?:19|20)\d{2})(?![\d-])/gi)].map((m) => Number(m[1])))];
}

function metricsIn(text: string): Metric[] {
  return METRIC_WORDS.filter(([, re]) => re.test(text)).map(([m]) => m);
}

function allowedDerivedKeys(text: string, metrics: Metric[]): Set<string> | null {
  const keys = new Set<string>();
  if (GROWTH_WORDS.test(text)) for (const m of metrics) keys.add(`${m}_growth`);
  if (/gross margin/i.test(text)) keys.add("gross_margin");
  if (/operating margin/i.test(text)) keys.add("operating_margin");
  if (/net margin/i.test(text)) keys.add("net_margin");
  if (metrics.includes("rd_expense") && /(share|of revenue|of sales|intensity|% of)/i.test(text)) keys.add("rd_share");
  if (metrics.includes("capex") && /(share|of revenue|of sales|intensity|% of)/i.test(text)) keys.add("capex_share");
  return keys.size ? keys : null;
}

// Split into sentences, keeping offsets. Bullets and lines are hard breaks.
export function sentences(text: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const re = /[^]*?(?:[.!?]\s+(?=[A-Z(])|$)/g; // trailing spaces (blanked citations) stay with their sentence
    for (const m of line.matchAll(re)) {
      if (m[0].trim()) out.push({ text: m[0], start: offset + m.index! });
      if (m[0] === "") break;
    }
    offset += line.length + 1;
  }
  return out;
}

export function checkBrief(text: string, c: Company): Report {
  const derived = derivedValues(c);
  const excerptNumbers = c.excerpts.flatMap((e) => extractNumbers(e.text));
  const citations = findCitations(text, c);
  const masked = citations.reduce((t, ci) => t.slice(0, ci.start) + " ".repeat(ci.end - ci.start) + t.slice(ci.end), text);

  const figures: Figure[] = [];
  for (const s of sentences(masked)) {
    const nums = extractNumbers(s.text, s.start);
    if (nums.length === 0) continue;
    const sentenceCitations = citations.filter((ci) => ci.start >= s.start && ci.start < s.start + s.text.length);
    const context = s.text.replace(/\s+/g, " ").trim();
    const years = yearsIn(context + " " + sentenceCitations.map((ci) => ci.raw).join(" "));
    const metrics = metricsIn(context);
    const keys = allowedDerivedKeys(context, metrics);

    nums.forEach((n, i) => {
      const nextStart = nums[i + 1]?.start ?? Infinity;
      // A figure's citations are the ones right after it; if none, the sentence-level ones that follow it.
      let own = sentenceCitations.filter((ci) => ci.start >= n.end && ci.start < nextStart);
      if (own.length === 0) own = sentenceCitations.filter((ci) => ci.start >= n.end);
      const resolvedFacts = own.flatMap((ci) => ci.facts);
      const inYears = <T extends { fiscalYear: number }>(x: T) => years.length === 0 || years.includes(x.fiscalYear);

      let status: Status = "unsupported";
      let matched: string | undefined;
      let expected: string | undefined;
      let backed = false;

      let offByPercent: number | undefined;
      const facts = c.facts.filter((f) => inYears(f) && (metrics.length === 0 || metrics.includes(f.metric)));
      const ratios = derived.filter((d) => inYears(d) && (!keys || keys.has(d.key)));

      if (n.comparator && (n.kind === "money" || n.kind === "percent") && (n.kind === "money" ? metrics.length : keys)) {
        // "under 30%": compare against the latest year in context.
        const pool: { fiscalYear: number; v: number; d: string }[] = n.kind === "money"
          ? facts.map((f) => ({ fiscalYear: f.fiscalYear, v: f.value, d: describeFact(f) }))
          : ratios.map((r) => ({ fiscalYear: r.fiscalYear, v: r.percent, d: describeDerived(r) }));
        const fy = Math.max(...pool.map((x) => x.fiscalYear));
        const latest = pool.filter((x) => x.fiscalYear === fy);
        if (latest.length) {
          const below = /under|below|less/.test(n.comparator);
          const inclusive = n.comparator === "at least";
          const ok = latest.every((x) => (below ? x.v < n.value : inclusive ? x.v >= n.value : x.v > n.value));
          status = ok ? "verified" : "wrong";
          (ok ? (matched = latest.map((x) => x.d).join("; ")) : (expected = latest.map((x) => x.d).join("; ")));
        }
      } else if (n.kind === "money" || (n.kind === "number" && Math.abs(n.value) >= 1e5)) {
        const hit = facts.find((f) => matchesAtPrecision(n.value, f.value, n.decimals, n.explicitSign));
        if (hit) {
          status = "verified";
          matched = describeFact(hit);
          backed = resolvedFacts.includes(hit);
        } else if (metrics.length === 1 && years.length >= 1) {
          const want = facts.filter((f) => f.metric === metrics[0]);
          if (want.length) {
            status = "wrong";
            expected = want.map(describeFact).join("; ");
            if (want.length === 1 && want[0].value > 0) offByPercent = ((Math.abs(n.value) - Math.abs(want[0].value)) / Math.abs(want[0].value)) * 100;
          }
        }
      } else if (n.kind === "percent") {
        const hit = ratios.find((d) => matchesAtPrecision(n.value, d.percent, n.decimals, n.explicitSign));
        if (hit) {
          status = "verified";
          matched = describeDerived(hit);
          backed = hit.inputs.every((f) => resolvedFacts.includes(f));
        } else if (keys && years.length >= 1 && ratios.length) {
          status = "wrong";
          expected = ratios.map(describeDerived).join("; ");
        }
      }
      if (status === "unsupported") {
        const inText = excerptNumbers.find((e) => e.kind === n.kind && close(Math.abs(e.value), Math.abs(n.value)));
        if (inText) {
          status = "verified";
          expected = undefined;
          matched = `10-K Item 1 text: "${inText.raw}"`;
        }
      }
      if (status === "verified" && matched?.startsWith("10-K")) backed = own.some((ci) => ci.excerpt && ci.status === "resolved");

      figures.push({ raw: n.raw, start: n.start, end: n.end, kind: n.kind, value: n.value, context, status, matched, expected, offByPercent, cited: own.length > 0, citationBacked: backed });
    });
  }

  const count = (p: (f: Figure) => boolean) => figures.filter(p).length;
  const countC = (s: CitationStatus) => citations.filter((ci) => ci.status === s).length;
  return {
    figures,
    citations,
    summary: {
      figures: figures.length,
      verified: count((f) => f.status === "verified"),
      wrong: count((f) => f.status === "wrong"),
      unsupported: count((f) => f.status === "unsupported"),
      cited: count((f) => f.cited),
      citationBacked: count((f) => f.citationBacked),
      citations: citations.length,
      citationsResolved: countC("resolved"),
      citationsPartial: countC("partial"),
      citationsBroken: countC("broken"),
    },
  };
}
