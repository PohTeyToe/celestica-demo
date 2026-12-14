// Read a complete local claim. Every step consumes a prefix, and both sides of
// the number must be exhausted. Nothing here searches for a familiar substring.
import type { Company, Metric } from "./model.ts";

type Measure = { metric: Metric; ratio?: string; sign?: 1 | -1 };
export type Reading = Measure & { year?: number; end?: string; approximate?: boolean; prior?: boolean; direction?: 1 | -1 };
type Clause = { left: string; right: string; approximate: boolean; comparison?: string };
export type Parse = Reading | { unknown: string; message?: string };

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
const greeting = /^\s*(?:hi|hello|dear)[ \t]+([\p{L}\p{N}’'.&-]+(?:[ \t]+[\p{L}\p{N}’'.&-]+)*)[ \t]*(,?[ \t]*[\r\n\u2028\u2029]|,)/iu;
const frame = /^(?:i (?:saw|noticed)(?: that)?|i read that|congrats on|according to your 10-k,?|per your annual report,?|please discuss the) /i;
const approximation = /(?<=^|[\s:=])(?:about|approximately|approx\.|roughly|around|~)$/i;
const reporting = /^(?:posted|reported|booked|generated)\b */i;
const growthPeriod = /^(?:year over year|on the year|over the prior year)$/i;
const rising = /^(?:rose|grew|increased|climbed|up|an increase of)\b/i;
const direction = /^(?:(?:rose|grew|increased|climbed|fell|declined|decreased|dropped)(?: (by|to|from))?|up|down)$/i;
const link = /^(?:was|were|is|of|at|hit|reported|posted|stood at|came in at|came to|ran at|totaled|totalled|reached|amounted to|:|=)(?= |$) */i;
const clean = (s: string) => s.trim().replace(/\s+/g," ");
const starts = (s: string, phrase: string) => s.toLowerCase().startsWith(phrase) && /^(?:[ ,:]|$)/.test(s.slice(phrase.length));

function aliases(c: Company) {
  const names = [c.legalName,c.name,c.ticker];
  if (c.ticker === "MRCY") names.push("Mercury");
  return names.map(name => name.toLowerCase());
}

function issuer(text: string, c: Company) {
  const pronoun = text.match(/^(?:you|your) /i);
  if (pronoun) return text.slice(pronoun[0].length);
  for (const name of aliases(c)) {
    for (const ending of ["'s","’s","’","'",""]) {
      if (!starts(text, name + ending)) continue;
      const rest = text.slice(name.length + ending.length).trim();
      if (!rest || reporting.test(rest) || year.test(rest) || /^(?:lost$|an? )/i.test(rest) || phrases.some(p => starts(rest,p))) return rest;
    }
  }
}

function read({left, right, comparison}: Clause, company: Company, previous?: Reading): Parse {
  let head = clean(left).replace(/^[-*•] +/,"");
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

  // A linked change uses the dollar measure of the preceding clause.
  // A margin or share is never shorthand for its numerator.
  if (previous && !previous.ratio && !previous.sign && !fiscalYear &&
      /^(up|down|grew|rose|fell|declined|an increase of|a decrease of|a change of)$/i.test(head)) {
    const sign = /^a change of$/i.test(head) ? undefined : rising.test(head) ? 1 : -1;
    return finishGrowth({metric:previous.metric, ratio:previous.metric+"_growth", sign, direction:sign, year:previous.year}, tail);
  }
  if (previous && (!previous.ratio || previous.ratio.endsWith("_growth")) && /^(?:to|from|up from|down from)$/i.test(head)) {
    tail = fiscal(tail);
    if (tail) return {unknown: tail};
    const prior = /from$/i.test(head);
    // "Up from" describes the current amount. An explicit base year must
    // be the previous year, and must not be shifted back a second time.
    if (prior && fiscalYear && previous.year !== fiscalYear+1) return {unknown:right};
    if (/^(up|down) from$/i.test(head)) {
      if (previous.ratio || previous.direction) return {unknown:head};
      previous.direction = rising.test(head) ? 1 : -1;
    }
    return {metric:previous.metric, year:prior ? previous.year : fiscalYear ?? previous.year, prior,
      sign:previous.ratio ? undefined : previous.sign, direction:previous.prior ? previous.direction : undefined};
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
  const lost = /^lost$/i.test(head);
  const noun = head.replace(/^an? /i,"");
  const phrase = phrases.find(p => starts(noun,p));
  let measure: Measure;
  if (lost) {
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
  const move = head.match(direction);
  if (move) {
    r.direction = rising.test(head) ? 1 : -1;
    if (/^(to|from)$/i.test(move[1])) {
      r.prior = move[1].toLowerCase() === "from";
    } else {
      if (r.ratio || r.sign) return {unknown:head};
      r.ratio = r.metric + "_growth";
      r.sign = r.direction;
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
  r.year = fiscalYear ?? (comparison ? undefined : previous?.year);
  if (r.ratio?.endsWith("_growth")) return finishGrowth(r,tail);
  return tail ? {unknown:tail} : r;
}

function finishGrowth(r: Reading, tail: string): Parse {
  if (!tail || growthPeriod.test(tail)) return r;
  const base = tail.match(/^(?:from|vs|versus|over|compared with|compared to) fy *(\d{4})$/i);
  return base && r.year === Number(base[1])+1 ? r : {unknown:tail};
}

// Only split *between* two figures, on an explicit coordinating join. An
// unrecognised gap belongs to both neighbours. A heading never sets a year.
export function addresses(parts: string[], company: Company, percents: (boolean | undefined)[]): Parse[] {
  // Only this slot, immediately before each amount, can carry a marker.
  // Parse the remaining words in full, including every connector.
  const clauses: Clause[] = parts.slice(1).map((right,i) => {
    const before = parts[i].trimEnd();
    const marker = before.match(approximation);
    return {left:before.slice(0,marker?.index).trimEnd(), right, approximate:!!marker};
  });
  const hello = parts[0].match(greeting);
  // Only a salutation on its own line is independent of the subject.
  if (hello && hello[2] === "," && !aliases(company).includes(clean(hello[1]).toLowerCase())) {
    return clauses.map(() => ({unknown:hello[1]}));
  }
  clauses[0].left = clean(clauses[0].left.slice(hello?.[0].length ?? 0)).replace(frame,"");
  for (let i=1; i<clauses.length; i++) {
    const gap = clean(clauses[i].left);
    const comparison = gap.match(/^(.*?)(?:,? |^)(compared with|compared to|versus|vs\.)(?: |$)(.*)$/i);
    const join = gap.match(/^(.*?)(?:,?\s*\b(?:and|while|with)(?: |$)|, |; | \(|^\()(.*)$/i);
    if (comparison) {
      clauses[i-1].right = comparison[1];
      clauses[i].comparison = comparison[2];
      clauses[i].left = comparison[3];
    } else if (join) {
      clauses[i-1].right = join[1];
      clauses[i].left = join[2];
      if (gap.includes("(")) clauses[i].right = clauses[i].right.replace(/^\s*\)/,"");
    } else if (/^(?:(?:up|down) )?from$/i.test(gap) ||
               (gap.toLowerCase() === "to" && (percents[i-1] || /\bfrom$/i.test(clean(clauses[i-1].left))))) {
      clauses[i-1].right = "";
    }
  }
  const readings: Reading[] = [];
  for (const [i,clause] of clauses.entries()) {
    const prior = readings.at(-1);
    const linked = prior && !!prior.ratio === percents[i-1];
    const result = read(clause,company,linked ? prior : undefined);
    // Unknown words leave the sentence outside this grammar. The next
    // sentence starts with its own subject, year and set of readings.
    if ("unknown" in result) return clauses.map(() => result);
    result.approximate = clause.approximate;
    // A comparison needs two stated years. Never borrow the first year
    // or silently choose the latest filing for an omitted comparison base.
    const join = clause.comparison;
    if (join && (!prior?.year || !result.year || prior.year === result.year)) {
      return clauses.map(() => ({unknown:join,message:"Give two different fiscal years for"}));
    }
    // A move starting at a prior amount needs a destination to compare.
    if (result.prior && result.direction && (percents[i] !== false || !/^to$/i.test(clean(clauses[i+1]?.left ?? "")))) {
      return clauses.map(() => ({unknown:clause.left}));
    }
    readings.push(result);
  }
  // "Revenue rose 9% to $912M in FY2025." The trailing year covers only
  // connected, fully parsed clauses in this sentence.
  let following: number | undefined;
  for (let i=readings.length-1; i>=0; i--) {
    const r = readings[i];
    following = r.year ?? following;
    if (following) r.year = following - (r.prior ? 1 : 0);
  }
  return readings;
}
