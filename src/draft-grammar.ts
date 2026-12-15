// Read a complete local claim. Every step consumes a prefix, and both sides of
// the number must be exhausted. Nothing here searches for a familiar substring.
import { EXAMPLES } from "./examples.ts";
import type { Company, Metric } from "./model.ts";

type Measure = { metric: Metric; ratio?: string; sign?: 1 | -1 };
export type Reading = Measure & {
  year?: number; end?: string; approximate?: boolean; direction?: 1 | -1;
  role?: "base" | "from" | "start" | "destination" | "suffix";
  baseYear?: number; targetYear?: number;
};
export type Move = {from: number; to: number; direction: 1 | -1; loss: boolean};
type Clause = { left: string; right: string; marker?: string; comparison?: string };
export type Parse = Reading | { unknown: string; message?: string; suffix?: string };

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
  const example = EXAMPLES.find(e => e.cik === c.cik);
  if (example) names.push(example.fullName ?? example.name,example.shortName);
  return [...new Set(names.map(name => name.toLowerCase()))];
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

function read({left, right, comparison}: Clause, company: Company, percent: boolean | undefined, previous?: Reading): Parse {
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

  if (previous && /^(?:from|up from|down from)$/i.test(head)) {
    tail = fiscal(tail);
    if (tail) return {unknown:tail};
    const directed = /^(up|down) from$/i.test(head);
    if (directed && previous.direction && previous.role !== "from") return {unknown:head};
    const growth = previous.ratio?.endsWith("_growth");
    return {metric:previous.metric, ratio:growth && !percent ? undefined : previous.ratio,
      sign:previous.ratio ? undefined : previous.sign, year:fiscalYear, role:"from",
      direction:directed ? (rising.test(head) ? 1 : -1) : previous.role === "from" ? undefined : previous.direction,
      targetYear:growth && !percent ? previous.year : undefined};
  }
  if (previous && !comparison && /^to$/i.test(head) && (previous.role === "start" || previous.role === "from" || previous.ratio?.endsWith("_growth"))) {
    tail = fiscal(tail);
    if (tail) return {unknown:tail};
    const growth = previous.ratio?.endsWith("_growth");
    if (growth && percent) return {unknown:head};
    if (previous.targetYear && fiscalYear && previous.targetYear !== fiscalYear) return {unknown:right};
    return {metric:previous.metric, role:"destination", year:fiscalYear ?? previous.targetYear,
      // The written subject of "FY2025 revenue grew 9% to X" dates X.
      targetYear:growth && previous.role !== "suffix" ? previous.year : undefined,
      ratio:growth ? undefined : previous.ratio, sign:growth ? undefined : previous.sign,
      // In "grew 9% to X", only the rate states a direction.
      direction:growth && previous.role !== "suffix" ? undefined : previous.direction};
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
  const suffix = previous && !fiscalYear && /^(up|down|grew|rose|fell|declined|an increase of|a decrease of|a change of)$/i.test(head);
  if (suffix) {
    const sign = /^a change of$/i.test(head) ? undefined : rising.test(head) ? 1 : -1;
    measure = {metric:previous.metric, ratio:previous.metric+"_growth", sign};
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
  if (suffix) {
    r.role = "suffix";
    r.direction = r.sign;
  } else if (comparison || measure === previous) r.role = "base";
  const move = head.match(direction);
  if (move) {
    r.direction = rising.test(head) ? 1 : -1;
    if (/^from$/i.test(move[1])) {
      // In "FY2025 revenue grew from X to Y" the prefix dates Y.
      r.role = "start";
      r.targetYear = fiscalYear;
      fiscalYear = undefined;
    } else if (!/^to$/i.test(move[1])) {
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
    const ended = company.facts.find(f => f.periodEnd === iso)?.fiscalYear;
    if (!ended || (fiscalYear && fiscalYear !== ended)) return {unknown:tail};
    fiscalYear = ended;
    tail = "";
  }
  r.year = fiscalYear;
  if (tail && r.ratio?.endsWith("_growth")) {
    const base = tail.match(/^(?:from|over) fy *(\d{4})$/i);
    if (base) r.baseYear = Number(base[1]);
    else if (/^(?:vs\.?|versus|compared with|compared to|against) fy *\d{4}$/i.test(tail)) r.role = "base";
    else if (!growthPeriod.test(tail)) return {unknown:tail};
    tail = "";
  }
  return tail ? {unknown:tail} : r;
}

type Sentence = {readings: Reading[]; dates: Reading[]; comparison: number; local: boolean};

// G1 permits one annual move per metric. G2 adds only its own prior year.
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

// Keep the endpoints of the written move even when one has no date.
// "X up from Y" and "from Y to X" both run from Y to X.
function levelMoves(readings: Reading[]): Move[] {
  const moves: Move[] = [];
  function add(from: number, to: number, direction?: 1 | -1) {
    const a = readings[from], b = readings[to];
    if (!direction || !a || !b || a.metric !== b.metric || a.ratio !== b.ratio || a.ratio?.endsWith("_growth")) return;
    moves.push({from,to,direction,loss:b.sign === -1});
  }
  for (let i=1; i<readings.length; i++) {
    const r = readings[i], prev = readings[i-1];
    if (r.role === "from") {
      add(i,prev.role === "suffix" ? i-2 : i-1,r.direction);
    } else if (r.role === "destination") {
      add(prev.role === "suffix" ? i-2 : i-1,i,r.direction);
    } else if (r.role !== "start" && readings[i+1]?.role !== "from") {
      // A fresh claim can repeat the measure ("and FY2026 sales fell to X").
      if (r.direction) add(i-1,i,r.direction);
      else if (!prev.role && moves.at(-1)?.to !== i-1) add(i,i-1,prev.direction);
    }
  }
  return moves;
}

// Only split *between* two figures, on an explicit coordinating join. An
// unrecognised gap belongs to both neighbours. A heading never sets a year.
export function addresses(parts: string[], company: Company, figures: {raw:string; percent?:boolean}[]): {readings: Parse[]; moves: Move[]} {
  const invalid = (error: Parse) => ({readings:figures.map(() => error),moves:[]});
  // Only this slot, immediately before each amount, can carry a marker.
  // Parse the remaining words in full, including every connector.
  const clauses: Clause[] = parts.slice(1).map((right,i) => {
    const before = parts[i].trimEnd();
    const marker = before.match(approximation);
    return {left:before.slice(0,marker?.index).trimEnd(), right, marker:marker?.[0]};
  });
  const hello = parts[0].match(greeting);
  // Only a salutation on its own line is independent of the subject.
  if (hello && hello[2] === "," && !aliases(company).includes(clean(hello[1]).toLowerCase())) {
    return invalid({unknown:hello[1]});
  }
  clauses[0].left = clean(clauses[0].left.slice(hello?.[0].length ?? 0)).replace(frame,"");
  for (let i=1; i<clauses.length; i++) {
    const gap = clean(clauses[i].left);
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
      const move = gap.match(/^(?:(.*?) )?((?:(?:up|down) )?from|to)$/i);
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
    const result = read(clause,company,figures[i].percent,linked ? prior : undefined);
    // Unknown words leave the sentence outside this grammar. The next
    // sentence starts with its own subject, year and set of readings.
    if ("unknown" in result) return invalid(result);
    result.approximate = !!clause.marker;
    const join = clause.comparison;
    if (join && !/^(while|whereas)$/i.test(join) && result.year && result.year === prior?.year) {
      return invalid({unknown:join,message:"Give two different fiscal years for"});
    }
    if (result.role === "start" && (figures[i].percent !== !!result.ratio || !/^to$/i.test(clean(clauses[i+1]?.left ?? "")))) {
      return invalid({unknown:clause.left});
    }
    readings.push(result);
  }

  // Y3 takes precedence over Y1 and Y2. Comparisons and multiple dates
  // require a year on each clause. Otherwise share the one stated year,
  // or leave it unset for the latest-filing notice on every row.
  const dates = readings.filter(r => r.year);
  const comparison = readings.findIndex((r,i) => clauses[i].comparison || r.role === "base" || r.role === "from" || r.role === "start");
  const moves = levelMoves(readings);
  const local = comparison >= 0 || dates.length > 1 || moves.length > 0 || readings.some(r => r.baseYear);
  const sentence = {readings,dates,comparison,local};
  const parsed = readings.map((r,i): Parse => {
    const {comparison:join,left,marker,right} = clauses[i];
    const prefix = r.role === "start" ? "from" : left;
    const words = clean([join,prefix,marker,figures[i].raw,r.baseYear && right].filter(Boolean).join(" "));
    if (r.ratio?.endsWith("_growth")) return bindGrowth(sentence,i,words);
    if (!local) return {...r,year:dates[0]?.year};
    const year = r.year ?? (r.role === "destination" ? r.targetYear : undefined);
    if (!year) return {unknown:words,message:"No fiscal year for"};

    return {...r,year,direction:undefined};
  });
  return {readings:parsed,moves};
}
