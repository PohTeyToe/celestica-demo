// Read a complete local claim. Every step consumes a prefix, and both sides of
// the number must be exhausted. Nothing here searches for a familiar substring.
import type { Company, Metric } from "./model.ts";

type Measure = { metric: Metric; ratio?: string; sign?: 1 | -1 };
export type Reading = Measure & { year?: number; end?: string; prior?: boolean };
type Clause = { left: string; right: string };
type Parse = Reading | { unknown: string };

const measures = new Map<string, Measure>();
function list(phrases: string, metric: Metric, ratio?: string, sign?: 1 | -1) {
  for (const phrase of phrases.split("|")) measures.set(phrase, {metric, ratio, sign});
}
list("revenue|revenues|total revenue|sales|top line", "revenue");
list("gross profit", "gross_profit");
list("operating income", "operating_income");
list("operating loss", "operating_income", undefined, -1);
list("operating profit", "operating_income", undefined, 1);
list("net income|net earnings", "net_income");
list("net loss", "net_income", undefined, -1);
list("net profit", "net_income", undefined, 1);
list("r&d|r&d expense|r and d|research and development", "rd_expense");
list("capex|capital spending|capital expenditures|capital expenditure|capital spend", "capex");
list("inventory|inventories", "inventory");
list("gross margin|gross margins", "gross_profit", "gross_margin");
list("operating margin|operating margins", "operating_income", "operating_margin");
list("net margin|net margins", "net_income", "net_margin");
list("r&d share of revenue|r&d as share of revenue|r&d as a share of revenue", "rd_expense", "rd_share");
list("capex as a share of revenue|capital spending as a share of revenue", "capex", "capex_share");
for (const [phrase, m] of [...measures]) {
  if (!m.ratio && !m.sign) list(phrase+" growth|"+phrase+" change", m.metric, m.metric+"_growth");
}

const phrases = [...measures.keys()].sort((a,b) => b.length - a.length);
const year = /^(?:(?:in|for|at the end of) )?(?:fy *|fiscal (?:year )?)((?:19|20)\d\d)\b[,:]? */i;
const reporting = /^(?:posted|reported|booked|generated)\b */i;
const direction = /^(?:(?:rose|grew|increased|climbed|fell|declined|decreased|dropped)(?: (by|to|from))?|up|down)$/i;
// The recorded lists use two explicit estimate markers. Compare the printed
// number only, never infer a range or a bound.
const link = /^(?:: *(?:about|~)|was|were|is|of|stood at|came in at|came to|ran at|totaled|totalled|reached|amounted to|:|=)(?= |$) */i;
const clean = (s: string) => s.trim().replace(/\s+/g," ");
const starts = (s: string, phrase: string) => s.toLowerCase().startsWith(phrase) && /^(?:[ ,:]|$)/.test(s.slice(phrase.length));

function issuer(text: string, c: Company) {
  const aliases = [c.legalName, c.name, c.ticker];
  if (c.ticker === "MRCY") aliases.push("Mercury");
  for (const name of aliases) {
    const lower = name.toLowerCase();
    for (const ending of ["'s","’s","’","'",""]) {
      if (!starts(text, lower + ending)) continue;
      const rest = text.slice(name.length + ending.length).trim();
      if (!rest || reporting.test(rest) || year.test(rest) || phrases.some(p => starts(rest,p))) return rest;
    }
  }
}

function read({left, right}: Clause, company: Company, previous?: Reading): Parse {
  let head = clean(left).replace(/^[-*•] +/,"").replace(/^please discuss the /i,"");
  let tail = clean(right);
  let fiscalYear: number | undefined;
  function fiscal(text: string) {
    const match = text.match(year);
    if (!match || fiscalYear) return text;
    fiscalYear = Number(match[1]);
    return text.slice(match[0].length);
  }
  head = fiscal(head);
  const subject = issuer(head,company);
  if (subject !== undefined) head = fiscal(subject.replace(reporting,""));

  // A linked change or level has its own unit. Never reuse a margin as money.
  if (previous && !previous.ratio?.endsWith("_margin") && !previous.ratio?.endsWith("_share")) {
    const change = /^(up|down|an increase of|a decrease of|a change of)$/i.test(head);
    if (!fiscalYear && change && (!tail || /^on the year$/i.test(tail))) {
      const sign = /^(up|an increase of)$/i.test(head) ? 1 : /^a change of$/i.test(head) ? undefined : -1;
      return {metric: previous.metric, ratio: previous.metric+"_growth", sign, year: previous.year};
    }
    if (/^(?:to|from|up from|down from)$/i.test(head)) {
      tail = fiscal(tail);
      if (tail) return {unknown: tail};
      return {metric: previous.metric, year: fiscalYear ?? previous.year, prior: /from$/i.test(head)};
    }
  }

  // Reverse order: "Mercury posted $912M in FY2025 revenue."
  if (!head && /^(?:in|of) /i.test(tail) && tail.match(year)?.[0] !== tail) {
    head = fiscal(tail.slice(3));
    tail = "";
  }
  const phrase = phrases.find(p => starts(head,p));
  let measure: Measure;
  if (phrase) {
    measure = measures.get(phrase)!;
    head = head.slice(phrase.length).trim().replace(/^, +/,"");
  } else if (previous && (!head || link.test(head)) && (fiscalYear || year.test(tail))) {
    measure = previous;
  } else {
    const unknown = head.replace(/ (?:was|were|is|of|totaled)$/i,"").replace(/:$/,"");
    return {unknown: unknown.replace(/ (?:fy *|fiscal (?:year )?)\d{4} .*$/i,"") || tail};
  }
  head = fiscal(head);
  const r: Reading = {metric:measure.metric, ratio:measure.ratio, sign:measure.sign};
  const move = head.match(direction);
  if (move) {
    if (r.ratio || r.sign) return {unknown:head};
    if (/^(to|from)$/i.test(move[1])) {
      r.prior = move[1].toLowerCase() === "from";
    } else {
      r.ratio = r.metric + "_growth";
      r.sign = /^(rose|grew|increased|climbed|up)\b/i.test(head) ? 1 : -1;
    }
  } else {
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
  }
  if (!r.ratio && (r.metric === "rd_expense" || r.metric === "capex") && /^of (revenue|sales)\b/i.test(tail)) {
    r.ratio = r.metric === "rd_expense" ? "rd_share" : "capex_share";
    tail = tail.replace(/^of (revenue|sales) */i,"");
  }
  tail = fiscal(tail);
  const end = tail.match(/^for the year ended (\d{4}-\d\d-\d\d|[a-z]+ \d\d?,? \d{4})$/i);
  if (end) {
    const iso = /^\d/.test(end[1]) ? end[1] : company.facts.find(f => {
      const date = new Date(f.periodEnd).toLocaleDateString("en-US",{timeZone:"UTC",month:"long",day:"numeric",year:"numeric"});
      return date.replace(",","").toLowerCase() === end[1].replace(",","").toLowerCase();
    })?.periodEnd;
    if (!iso) return {unknown:tail};
    r.end = iso;
    fiscalYear ??= company.facts.find(f => f.periodEnd === iso)?.fiscalYear;
    tail = "";
  }
  r.year = fiscalYear ?? previous?.year;
  const base = tail.match(/^(?:from|vs|versus|over|compared with|compared to) fy *(\d{4})$/i);
  if (base && r.ratio?.endsWith("_growth") && r.year === Number(base[1])+1) tail = "";
  return tail ? {unknown:tail} : r;
}

// Only split *between* two figures, on an explicit coordinating join. An
// unrecognised gap belongs to both neighbours. A heading never sets a year.
export function addresses(parts: string[], company: Company, percents: (boolean | undefined)[]): Parse[] {
  const clauses = parts.slice(1).map((right,i) => ({left:parts[i], right}));
  for (let i=1; i<clauses.length; i++) {
    const gap = clean(parts[i]);
    const join = gap.match(/^(.*?)(?:,?\s*\b(?:and|while|with|versus)(?: |$)|, |; | \(|^\()(.*)$/i);
    if (join) {
      clauses[i-1].right = join[1];
      clauses[i].left = join[2];
      if (gap.includes("(")) clauses[i].right = clauses[i].right.replace(/^\s*\)/,"");
    } else if (/^(?:(?:up|down) )?from$/i.test(gap) ||
               (gap.toLowerCase() === "to" && (percents[i-1] || /\bfrom$/i.test(clean(clauses[i-1].left))))) {
      clauses[i-1].right = "";
    }
  }
  const readings: Parse[] = [];
  for (const [i,clause] of clauses.entries()) {
    const prior = readings.at(-1);
    readings.push(read(clause,company,prior && "metric" in prior && !!prior.ratio === percents[i-1] ? prior : undefined));
  }
  // "Revenue rose 9% to $912M in FY2025." The trailing year covers only
  // connected, fully parsed clauses in this sentence.
  let following: number | undefined;
  for (let i=readings.length-1; i>=0; i--) {
    const r = readings[i];
    if ("unknown" in r) following = undefined;
    else {
      following = r.year ?? following;
      if (following) r.year = following - (r.prior ? 1 : 0);
    }
  }
  return readings;
}
