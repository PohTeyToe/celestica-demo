// Read a complete local claim. Every step consumes a prefix, and both sides of
// the number must be exhausted. Nothing here searches for a familiar substring.
import { words } from "./draft-words.ts";
import { EXAMPLES } from "./examples.ts";
import type { Company, Metric } from "./model.ts";

type Measure = { metric: Metric; ratio?: string; sign?: 1 | -1 };
export type Reading = Measure & {
  year?: number; end?: string; approximate?: boolean;
  alias?: "sales" | "profit";
  role?: "base" | "from" | "destination" | "suffix";
  baseYear?: number; targetYear?: number;
};
export type Clause = { left: string; right: string; marker?: string; comparison?: string; bare?: boolean };
export type Parse = Reading | { unknown: string; message?: string; suffix?: string };

export const measures = new Map<string, Measure>();
function list(phrases: string, metric: Metric, ratio?: string, sign?: 1 | -1) {
  for (const phrase of phrases.split("|")) {
    if (measures.has(phrase)) throw Error("Duplicate metric phrase "+phrase);
    measures.set(phrase,{metric,ratio,sign});
  }
}
list("revenue|revenues|total revenue|total revenues|sales|net sales|total sales|top line|top-line", "revenue");
list("gross profit|gross profits", "gross_profit");
list("operating income|operating earnings|income from operations", "operating_income");
list("operating loss", "operating_income", undefined, -1);
list("operating profit", "operating_income", undefined, 1);
list("net income|net earnings|bottom line|bottom-line", "net_income");
list("net loss", "net_income", undefined, -1);
list("net profit|profit", "net_income", undefined, 1);
for (const term of ["r&d","r and d","research and development","research & development"]) {
  for (const suffix of [""," expense"," expenses"," spend"," spending"," cost"," costs"]) list(term+suffix,"rd_expense");
}
list("capex|cap ex|capital spending|capital expenditures|capital expenditure|capital spend", "capex");
list("inventory|inventories|net inventory|inventory net", "inventory");
list("gross margin|gross margins|gross profit margin|gross profit margins", "gross_profit", "gross_margin");
list("operating margin|operating margins|operating profit margin|operating profit margins", "operating_income", "operating_margin");
list("net margin|net margins|net profit margin|net profit margins", "net_income", "net_margin");
list("r&d as a percentage of revenue|r&d share of revenue|r&d as share of revenue|r&d as a share of revenue", "rd_expense", "rd_share");
list("capex share of revenue|capex as a percentage of revenue|capex as a share of revenue|capital spending as a share of revenue", "capex", "capex_share");
for (const [phrase, m] of [...measures]) {
  if (!m.ratio && !m.sign) list(phrase+" growth|"+phrase+" change", m.metric, m.metric+"_growth");
}

const phrases = [...measures.keys()].sort((a,b) => b.length - a.length);

// Mask exactly the year spellings we can bind, including in comparisons.
// Two-digit fiscal labels denote years in the 2000s.
export const fiscalYearToken = words("(?:fy\\s*|fiscal\\s+(?:year\\s+)?)(?:(?:19|20)\\d\\d|['’]?\\d\\d)|the\\s+(?:19|20)\\d\\d\\s+fiscal\\s+year","gi");
export const trailingYear = new RegExp("^\\(("+fiscalYearToken.source+")\\)$","iu");
const year = new RegExp("^(?:(?:in|for|at the end of) )?("+fiscalYearToken.source+")[,:]? *","iu");
function yearNumber(label: string) {
  const digits = label.replace(/\D/g,"");
  return Number(digits.length === 2 ? "20"+digits : digits);
}

const approximation = /(?<=^|[\s:=])(?:about|approximately|approx\.|roughly|around|~)$/i;
// Completed reports only. The same predicate can precede a metric or its amount.
const recorded = "posted|reported|booked|generated|had|did|made|earned|brought in|came in at|landed at|clocked in at|hit|reached";
const reporting = new RegExp("^(?:"+recorded+")(?= |$) *","i");
const period = new RegExp("(?:^| )(?:(?:from|over|vs\\.?|versus) ("+fiscalYearToken.source+")|year over year|on the year|over the prior year)$","iu");
// A stated target can also follow the base in "over FY24 in FY25".
const baseThenTarget = new RegExp("^(?:from|over|vs\\.?|versus) ("+fiscalYearToken.source+") (in "+fiscalYearToken.source+")$","iu");
export function growthPeriod(text: string, allowTarget = false) {
  const reversed = allowTarget && text.match(baseThenTarget);
  if (reversed) return {index:0,base:yearNumber(reversed[1]),target:reversed[2]};
  const match = text.match(period);
  if (match) return {index:match.index, base:match[1] ? yearNumber(match[1]) : undefined};
}
const link = new RegExp("^(?:"+recorded+"|was|were|is|of|at|stood at|came to|ran at|totaled|totalled|amounted to|[-–—]|:|=)(?= |$) *","i");
const clean = (s: string) => s.trim().replace(/\s+/g," ");
const starts = (s: string, phrase: string) => s.toLowerCase().startsWith(phrase) && /^(?:[ ,:]|$)/.test(s.slice(phrase.length));

export function aliases(c: Company) {
  const names = [c.legalName,c.name,c.ticker];
  if (/\b(?:inc|corp|ltd|co)$/i.test(c.legalName)) names.push(c.legalName+".");
  const example = EXAMPLES.find(e => e.cik === c.cik);
  if (example) names.push(example.fullName ?? example.name,example.shortName);
  return [...new Set(names.map(name => name.toLowerCase()))];
}

function issuer(text: string, c: Company) {
  const pronoun = text.match(/^(?:you|your|they|their|the company(?:['’]s)?) /i);
  if (pronoun) return text.slice(pronoun[0].length);
  for (const name of aliases(c)) {
    for (const ending of ["'s","’s","’","'",""]) {
      if (!starts(text, name + ending)) continue;
      const rest = text.slice(name.length + ending.length).trim();
      if (!rest || reporting.test(rest) || year.test(rest) || /^(?:lost$|an? )/i.test(rest) || phrases.some(p => starts(rest,p))) return rest;
    }
  }
}

// Read only a date, with no other words, on a second amount.
export function fiscalDate(text: string) {
  const match = text.match(year);
  if (match?.[0] === text) return yearNumber(match[1]);
}

export function readClaim({left, right, comparison, bare}: Clause, company: Company, percent?: boolean, previous?: Reading): Parse {
  let head = clean(left);
  let tail = clean(right);
  let fiscalYear: number | undefined;
  function fiscal(text: string) {
    const match = text.match(year);
    if (!match || fiscalYear) return text;
    fiscalYear = yearNumber(match[1]);
    return text.slice(match[0].length);
  }
  head = fiscal(head);
  const subject = issuer(head,company) ?? (reporting.test(head) ? head : undefined);
  if (subject !== undefined) {
    const reported = subject.replace(reporting,"");
    const dated = reported.replace(/^an? /i,"");
    head = fiscal(year.test(dated) ? dated : reported);
  }

  if (previous && /^from$/i.test(head)) {
    tail = fiscal(tail);
    if (tail) return {unknown:tail};
    const growth = previous.ratio?.endsWith("_growth");
    return {metric:previous.metric, ratio:growth && !percent ? undefined : previous.ratio,
      sign:previous.ratio ? undefined : previous.sign, year:fiscalYear, role:"from",
      targetYear:growth && !percent ? previous.year : undefined};
  }
  if (previous && !comparison && /^to$/i.test(head) && (previous.role === "from" || previous.ratio?.endsWith("_growth"))) {
    tail = fiscal(tail);
    const growth = previous.ratio?.endsWith("_growth");
    if (tail || (growth && percent) || (previous.targetYear && fiscalYear && previous.targetYear !== fiscalYear)) return {unknown:tail || head};
    return {metric:previous.metric, role:"destination", year:fiscalYear ?? previous.targetYear,
      targetYear:growth && previous.role !== "suffix" ? previous.year : undefined,
      ratio:growth ? undefined : previous.ratio, sign:growth ? undefined : previous.sign};
  }

  // In "$912M in FY2025 revenue" and "a 27.9% gross margin in FY2025"
  // only the complete metric and a fiscal year can follow the amount.
  if ((!head || /^an?$/i.test(head)) && tail && tail.match(year)?.[0] !== tail) {
    const noun = fiscal(tail.replace(/^(?:in|of) /i,""));
    const phrase = phrases.find(p => starts(noun,p));
    if (!phrase) return {unknown:noun};
    tail = fiscal(noun.slice(phrase.length).trim());
    if (tail) return {unknown:tail};
    head = phrase;
  }
  const noun = head.replace(/^an? /i,"");
  const phrase = phrases.find(p => starts(noun,p));
  let measure: Measure;
  const suffix = previous && !fiscalYear && /^a change of$/i.test(head);
  if (suffix) {
    measure = {metric:previous.metric, ratio:previous.metric+"_growth"};
    head = "";
  } else if (/^lost$/i.test(head)) {
    measure = {metric:"net_income",sign:-1};
    head = "";
  } else if (phrase) {
    measure = measures.get(phrase)!;
    head = noun.slice(phrase.length).trim().replace(/^, +/,"");
  } else if (previous && (!head || link.test(head)) && (comparison || fiscalYear || year.test(tail))) {
    measure = previous;
  } else {
    const unknown = head.replace(/ (?:was|were|is|of|totaled)$/i,"").replace(/:$/,"");
    return {unknown: unknown.replace(/ (?:fy *|fiscal (?:year )?)\d{4} .*$/i,"") || tail};
  }
  head = fiscal(head);
  const r: Reading = {metric:measure.metric, ratio:measure.ratio, sign:measure.sign};
  if (phrase && /^(?:net |total )?sales\b/.test(phrase)) r.alias = "sales";
  else if (phrase === "profit") r.alias = "profit";
  else if (measure === previous) r.alias = previous.alias;
  if (suffix) r.role = "suffix";
  else if (comparison || measure === previous) r.role = "base";
  // The same exact filing date may follow the metric or the amount.
  const dated = head.match(/^(for the year ended .+) (?:was|were|is)$/i);
  if (dated && !tail) {
    tail = dated[1];
    head = "";
  }
  // The directional grammar has already consumed the predicate.
  if (bare && (!phrase || head)) return {unknown:left};
  head = head.replace(link,"");
  if (head || /^(loss|profit)$/i.test(tail)) {
    const income = r.metric === "net_income" || r.metric === "operating_income";
    if (!r.sign && /^(negative|minus)$/i.test(head)) r.sign = -1;
    else if (income && !r.ratio && !r.sign && /^a (loss|profit) of$/i.test(head)) r.sign = /loss/i.test(head) ? -1 : 1;
    else if (income && !r.ratio && !r.sign && !head) {
      r.sign = /^loss$/i.test(tail) ? -1 : 1;
      tail = "";
    } else return {unknown:head.replace(/ (?:was|were|is|totaled)$/i,"") || tail};
  }
  if (!r.ratio && (r.metric === "rd_expense" || r.metric === "capex") && /^of (revenue|sales)\b/i.test(tail)) {
    r.ratio = r.metric === "rd_expense" ? "rd_share" : "capex_share";
    tail = tail.replace(/^of (revenue|sales) */i,"");
  }
  tail = fiscal(tail);
  tail = tail.replace(/^(for the year ended) (\d\d?) ([a-z]+) (\d{4})$/i,"$1 $3 $2 $4");
  const end = tail.match(/^for the year ended (\d{4}-\d\d-\d\d|[a-z]+ \d\d?,? \d{4})$/i);
  if (end) {
    const iso = /^\d/.test(end[1]) ? end[1] : company.facts.find(f => {
      const date = new Date(f.periodEnd).toLocaleDateString("en-US",{timeZone:"UTC",month:"long",day:"numeric",year:"numeric"});
      return date.replace(",","").toLowerCase() === end[1].replace(",","").toLowerCase();
    })?.periodEnd;
    if (!iso) return {unknown:tail};
    r.end = iso;
    const ended = company.facts.find(f => f.periodEnd === iso)?.fiscalYear;
    if (!ended || (fiscalYear && fiscalYear !== ended)) return {unknown:tail};
    fiscalYear = ended;
    tail = "";
  }
  r.year = fiscalYear;
  if (tail && r.ratio?.endsWith("_growth")) {
    const change = growthPeriod(tail);
    if (change?.index === 0) r.baseYear = change.base;
    else if (/^(?:compared with|compared to|against) /i.test(tail) &&
      fiscalDate(tail.replace(/^(?:compared with|compared to|against) /i,""))) r.role = "base";
    else return {unknown:tail};
    tail = "";
  }
  return tail ? {unknown:tail} : r;
}

type Sentence = {readings: Reading[]; dates: Reading[]; comparison: number; local: boolean};

// A named growth cell or neutral "a change of" can share a year.
// Inspect the dates as written, before a shared year is applied to levels.
function bindGrowth({readings,dates,comparison,local}: Sentence, i: number, words: string): Parse {
  const rate = readings[i];
  const reject = (suffix: string) => ({unknown:words, suffix});
  if (comparison >= 0) return reject(comparison < i ? "after a comparison" : "in a comparison");
  if (readings.some(r => r !== rate && r.ratio === rate.ratio)) return reject("with two growth rates for the same measure");
  const levels = readings.filter(r => !r.ratio && r.metric === rate.metric);
  if (levels.length > 1) return reject("with two amounts for the same measure");
  if (rate.role === "suffix" && (levels[0] !== readings[i-1] || levels[0]?.sign)) return reject("without a matching amount");
  if (dates.length > 1 || readings.some(r => r !== rate && r.baseYear)) return reject("with two fiscal years");
  const [dated] = dates;
  const destination = dated?.role === "destination" && dated === readings[i+1];
  if (readings.indexOf(dated) > i && !destination) return reject("with the year only in a later clause");
  if (local && !(rate.year || destination || (rate.role === "suffix" && levels[0].year))) {
    return {unknown:words,message:"No fiscal year for the change in"};
  }
  const year = dated?.year;
  if (rate.baseYear && year && rate.baseYear !== year-1) return reject("because FY"+year+" growth uses FY"+(year-1));
  return {...rate,year};
}

const emphasis = /(^|\s)(\*{1,3}|_{1,3})([^*_\n]+?)\2(?=[:\s]|$)/g;

export function prepare(parts: string[]) {
  // Only this slot, immediately before each amount, can carry a marker.
  // Parse the remaining words in full, including every connector.
  const clauses: Clause[] = parts.slice(1).map((right,i) => {
    const before = parts[i].trimEnd();
    const marker = before.match(approximation);
    return {left:before.slice(0,marker?.index).trimEnd(), right, marker:marker?.[0]};
  });
  for (const clause of clauses) {
    clause.left = clean(clause.left.replace(emphasis,"$1$3")).replace(/(\p{L})([–—-])$/u,"$1 $2");
  }
  clauses.at(-1)!.right = clean(parts.at(-1)!).replace(trailingYear,"in $1");
  return clauses;
}

// Y1–Y3 for claims without a direction. Only split on explicit joins.
export function addresses(clauses: Clause[], company: Company, figures: {raw:string; percent?:boolean}[]): Parse[] {
  const invalid = (error: Parse) => clauses.map(() => error);
  for (let i=1; i<clauses.length; i++) {
    const gap = clauses[i].left;
    const comparison = gap.match(/^(.*?)(?:,? |^)(compared with|compared to|versus|vs\.?|against|while|whereas)(?: |$)(.*)$/i);
    const join = gap.match(/^(.*?)(?:,?\s*\b(?:and|but|with)(?: |$)|, |; | \(|^\()(.*)$/i);
    if (comparison) {
      clauses[i-1].right = comparison[1];
      clauses[i].comparison = comparison[2];
      clauses[i].left = comparison[3];
    } else if (join) {
      clauses[i-1].right = join[1];
      clauses[i].left = join[2];
      if (gap.includes("(")) clauses[i].right = clauses[i].right.replace(/^\s*\)/,"");
    } else {
      const move = gap.match(/^(?:(.*?) )?(from|to)$/i);
      if (move) {
        clauses[i-1].right = move[1] ?? "";
        clauses[i].left = move[2];
      }
    }
  }
  const readings: Reading[] = [];
  for (const [i,clause] of clauses.entries()) {
    const prior = readings.at(-1);
    const linked = prior && !!prior.ratio === figures[i-1].percent;
    const result = readClaim(clause,company,figures[i].percent,linked ? prior : undefined);
    // Unknown words leave the sentence outside this grammar. The next
    // sentence starts with its own subject, year and set of readings.
    if ("unknown" in result) return invalid(result);
    result.approximate = !!clause.marker;
    const join = clause.comparison;
    if (join && !/^(while|whereas)$/i.test(join) && result.year && result.year === prior?.year) {
      return invalid({unknown:join,message:"Give two different fiscal years for"});
    }
    readings.push(result);
  }

  // Y3 takes precedence over Y1 and Y2. Comparisons and multiple dates
  // require a year on each clause. Otherwise share the one stated year,
  // or leave it unset for the latest-filing notice on every row.
  const dates = readings.filter(r => r.year);
  const comparison = readings.findIndex((r,i) => clauses[i].comparison || r.role === "base" || r.role === "from");
  const local = comparison >= 0 || dates.length > 1 || readings.some(r => r.baseYear);
  const sentence = {readings,dates,comparison,local};
  return readings.map((r,i): Parse => {
    const {comparison:join,left,marker,right} = clauses[i];
    const words = clean([join,left,marker,figures[i].raw,r.baseYear && right].filter(Boolean).join(" "));
    if (r.ratio?.endsWith("_growth")) return bindGrowth(sentence,i,words);
    if (!local) return {...r,year:dates[0]?.year};
    const year = r.year ?? (r.role === "destination" ? r.targetYear : undefined);
    return year ? {...r,year} : {unknown:words,message:"No fiscal year for"};
  });
}
