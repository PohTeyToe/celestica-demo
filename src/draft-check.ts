import { CITATION, matchesAtPrecision } from "./check.ts";
import { fmtMoney, fmtPct } from "./brief.ts";
import { addresses, aliases, fiscalDate, fiscalYearToken, growthPeriod, measures, prepare, readClaim, type Clause, type Parse, type Reading } from "./draft-grammar.ts";
import { documentName, title, words, type Note } from "./draft-words.ts";
import { points, numberedLabel, mentionsMeasure, calendarDate } from "./draft-context.ts";
import { closing, neutral, priorName, surround } from "./draft-surround.ts";
import { header, mailBody } from "./draft-mail.ts";
import { derivedValues, latestYear, METRIC_LABELS, type Company, type Derived, type Fact, type Metric } from "./model.ts";

export const MAX_DRAFT = 25_000;
export type DraftStatus = "same" | "different" | "no_cell";
export type FilingCell = {
  company: string;
  label: string;
  fiscalYear: number;
  periodEnd: string;
  currency: "USD";
  period: "annual";
  basis: "as filed";
  unit: "USD" | "percent";
  value: number;
  display: string;
  inputs: Fact[];
};
export type DraftFigure = {
  raw: string;
  start: number;
  end: number;
  status: DraftStatus;
  metric?: Metric;
  fiscalYear?: number;
  cell?: FilingCell;
  description: string;
  context: string;
  unread?: string[];
};
type Summary = { figures: number; same: number; different: number; no_cell: number; unread: number };
export type DraftReport = { figures: DraftFigure[]; summary: Summary; nearby: Note[] };
export const summaryText = (s: Summary) => s.same+" matching · "+s.different+" differing · "+s.no_cell+" no cell · "+s.unread+" with unread text";

// A spelled-out figure is visible in the editor but has no numeric value.
// Recognize financial units so ordinary prose ("one more call") isn't a claim.
const wordNumber = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;
const spelled = new RegExp(wordNumber.source + "(?:[\\s-]+(?:" + wordNumber.source +
  "|hundred|and)){0,16}\\s+(?:(?:thousand|million|billion|trillion)(?:\\s+dollars?)?|dollars?|percent)\\b", "gi");

const scales: Record<string, number> = {k:3, thousand:3, m:6, mn:6, million:6, b:9, bn:9, billion:9, t:12, trillion:12};
// Capture the numeral even when the currency or unit is unfamiliar. Those
// words stay in the surrounding clause and must be consumed by the grammar.
const literal = /(?:(?<![\w.])|(?<=\b[a-z]{3})(?=\d))[-+−]?(?:\(\s*)?(?:(?:usd\s*\$?|us\$|\$)\s*)?(?:\(\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\)(?=[kmbt]))?(?:\s*(?:thousand|million|billion|trillion|bn|mn|[kmbt])\b)?(?:\s*(?:%|percent\b|usd\b|dollars?\b))?\)?/gi;
const amount = /^([-+−]?)(\(?)((?:usd\$?|us\$|\$)?)(\(?)(\d+)(?:\.(\d+))?(\)?)(thousand|million|billion|trillion|mn|bn|[kmbt])?(%|percent|usd|dollars?)?(\)?)$/i;
function parse(raw: string) {
  const m = raw.toLowerCase().replace(/[\s,]/g,"").match(amount);
  if (!m) return;
  const [, sign, open, currency, inner, integer, fraction="", close, scale, unit, outer] = m;
  const percent = unit === "%" || unit === "percent";
  const accounting = open || inner;
  if (accounting || close || outer) {
    if (!currency || percent || sign || (open && inner) || (outer && close) || !accounting || !(close || outer)) return;
  }
  if (percent ? currency || scale : !currency && !scale && !unit) return;
  const places = fraction.length - (scales[scale] ?? 0);
  const digits = Number(integer + fraction);
  if (!Number.isSafeInteger(digits) || Math.abs(places) > 20) return;
  const value = Number(digits+"e"+(-places)) * (accounting || sign === "-" || sign === "−" ? -1 : 1);
  return {value, places, percent, signed:!!(sign || accounting)};
}

type Token = {number: ReturnType<typeof parse>; raw: string; start: number; end: number; refs: string[]};
function tokenize(sentence: string, offset: number) {
  const blank = (s:string) => "#".repeat(s.length);
  const masked = sentence.replace(CITATION, blank)
    .replace(/^[ \t]*\[\^?\d+\]:/gm,blank)
    .replace(/\b\d{4}-\d\d-\d\d\b|\b(?:fy\s*)?\d{4}\s*[/–-]\s*\d{2,4}\b/gi,blank)
    .replace(contact,blank)
    .replace(calendarDate,blank).replace(/\bISO +\d+\b/gi,blank)
    .replace(fiscalYearToken,blank).replace(documentName,blank)
    .replace(/\b(?:\d+\s+(?:days?|weeks?|months?|quarters?|years?)|item \d+)\b/gi,blank);
  let bareYear: string | undefined;
  const tokens: Token[] = [];
  for (const m of [...masked.matchAll(literal), ...masked.matchAll(spelled)]) {
    let raw = m[0];
    if (/^\(?(?:19|20)\d\d\)?$/.test(raw)) {
      bareYear ??= raw.replace(/[()]/g,"");
      continue;
    }
    if (/^\d+$/.test(raw) && /[a-z]/i.test(masked[m.index+raw.length] ?? "")) continue;
    if (raw.endsWith(")") && !raw.includes("(")) raw = raw.slice(0,-1);
    tokens.push({number:parse(raw), raw, start:offset+m.index, end:offset+m.index+raw.length, refs:[]});
  }
  tokens.sort((a,b) => a.start-b.start);
  const parts = [sentence.slice(0,(tokens[0]?.start ?? offset)-offset)];
  for (const [i,token] of tokens.entries()) {
    const after = sentence.slice(token.end-offset,(tokens[i+1]?.start ?? offset+sentence.length)-offset);
    // Only trailing citations qualify the figure. Internal brackets stay in place.
    const refs = after.trimEnd().match(/(?:\s*\[[^\[\]]*\d{10}-\d{2}-\d{6}[^\[\]]*\])+$/);
    if (refs) token.refs = [...refs[0].matchAll(CITATION)].flatMap(m => m[0].slice(1,-1).split(";").map(s => s.trim()));
    const rest = after.slice(0,refs?.index);
    // In "gross margin X% (gross profit $Y) [sources]" the citations
    // describe the entire ratio. Its inputs also identify the inner amount.
    if (i && rest.trim() === ")" && parts[i].trim().startsWith("(")) {
      tokens[i-1].refs = token.refs;
      token.refs = [];
    }
    parts.push(rest);
  }
  return {tokens,parts,bareYear};
}

function cited(ref: string, inputs: Fact[]) {
  const parts = ref.match(/^FY\s?(\d{4}),?\s+([^,]+),\s*(\d{10}-\d{2}-\d{6})$/i);
  if (!parts) return false;
  const [, year, tag, accession] = parts;
  return inputs.some(f => f.accession === accession && f.fiscalYear === Number(year) &&
    (tag === f.tag || tag === f.tag.replace(/^us-gaap:/, "") || tag === f.metric.replace("_", " ") || (tag === "R&D" && f.metric === "rd_expense")));
}

// Keep the precise value and the source cells alongside the display value.
// A percentage always uses the named formula, never the underlying dollars.
function resolve(c: Company, r: Reading & {year: number}, derived: Derived[]): FilingCell | undefined {
  const source = c.facts.find(f => f.metric === r.metric && f.fiscalYear === r.year);
  if (!source || (r.end && source.periodEnd !== r.end)) return;
  const ratio = derived.find(d => d.key === r.ratio && d.fiscalYear === r.year);
  if (r.ratio && !ratio) return;
  const inputs = ratio?.inputs ?? [source];
  const value = ratio?.percent ?? source.value;
  if (!Number.isFinite(value) || inputs.some(f => f.unit !== "USD")) return;
  return {
    company: c.name, label: ratio?.label.replace("change vs prior year","growth") ?? METRIC_LABELS[r.metric],
    fiscalYear: r.year, periodEnd: source.periodEnd, currency: "USD", period: "annual", basis: "as filed",
    unit: ratio ? "percent" : "USD", value, display: ratio ? fmtPct(value) : fmtMoney(value), inputs,
  };
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export function cellName(cell: FilingCell) {
  return cell.company + " · FY" + cell.fiscalYear + " " + cell.label + " (year ended " + dateFormat.format(new Date(cell.periodEnd)) +
    ", USD, annual, as filed)";
}

function precision(places: number, percent: boolean) {
  if (percent && !places) return "a whole percent";
  if (places > 0) return places + (places === 1 ? " decimal place" : " decimal places");
  return "$"+(10 ** -places).toLocaleString("en-US");
}

// Compare with the ordinary display precision first. Keep finer digits when
// the draft supplied them, and explain rounding only for a coarser amount.
function verdict(cell: FilingCell, value: number, places: number, same: boolean, approximate = false) {
  const precisionNote = approximate ? " at this precision" : "";
  const printed = parse(cell.display)!;
  const percent = cell.unit === "percent";
  const loss = !percent && cell.value < 0 && (cell.label === METRIC_LABELS.net_income || cell.label === METRIC_LABELS.operating_income);
  const amount = (display: string) => loss ? "a loss of "+display.slice(1) : display;
  const exact = () => percent
    ? cell.value.toLocaleString("en-US",{maximumFractionDigits:Math.max(4,places+1)})+"%"
    : cell.value.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
  if (!same) {
    const display = Math.abs(printed.value) === Math.abs(value) ? exact() : cell.display;
    return "Different"+precisionNote+", filing says "+amount(display);
  }
  if (places < printed.places && value !== cell.value) {
    const k = 10**places;
    const rounded = Math.round(Math.abs(cell.value)*k) === Math.round(Math.abs(value)*k);
    return "Same as filing"+precisionNote+" when "+(rounded ? "rounded" : "truncated")+" to "+precision(places,percent)+
      " (filing "+amount(cell.display)+")";
  }
  const display = places > printed.places || printed.value !== value ? exact() : cell.display;
  return "Same as filing"+precisionNote+" ("+amount(display)+")";
}

function notice(year: number | undefined, filed: number, approximate: boolean | undefined, raw: string) {
  return (year ? "" : "No year in the draft. Compared with the latest filed year, FY"+filed+". ")+
    (approximate ? "About "+raw+". " : "");
}

function metricName(label: string, loss = false) {
  return label.replace(" income (loss)",loss ? " loss" : " income").replace(/^[A-Z](?!&)/,c=>c.toLowerCase());
}

function movementVerb(change: number) {
  return change > 0 ? "rose" : change < 0 ? "fell" : "was unchanged";
}

// Carry enough precision to show which filed value was higher, even
// when the usual one-decimal percentages look identical.
function distinguish(current: FilingCell, prior: FilingCell) {
  if (current.display !== prior.display || current.value === prior.value) return false;
  const [,decimals,unit] = current.display.match(/(\.\d+)?([KMB%])$/)!;
  const scale = 10 ** (scales[unit.toLowerCase()] ?? 0);
  const show = (n: number, digits: number) => (n < 0 ? "-" : "")+(current.unit === "USD" ? "$" : "")+
    (Math.abs(n)/scale).toFixed(digits)+unit;
  for (let digits = decimals?.length ?? 1; digits <= 15; digits++) {
    current.display = show(current.value,digits);
    prior.display = show(prior.value,digits);
    if (current.display !== prior.display) break;
  }
  return true;
}

function wrongDirection(row: DraftFigure, earlier: FilingCell, loss: boolean, change: number, year: number | undefined, approximate: boolean, detailed: boolean): DraftFigure {
  const later = row.cell!;
  const note = notice(year,later.fiscalYear,approximate,row.raw);
  const verb = movementVerb(change);
  const name = metricName(later.label,loss);
  const shown = loss ? earlier.display.replace(/^-/, "") : earlier.display;
  const more = detailed ? " to "+(loss ? later.display.replace(/^-/,"") : later.display)+" in FY"+later.fiscalYear : "";
  const movement = name+" "+verb+" from "+shown+" in FY"+earlier.fiscalYear+more+".";
  const precision = approximate || detailed ? " at this precision" : "";
  const description = row.status === "same"
    ? note+"Wrong direction. "+row.raw+" matches the filing"+precision+", but "+movement+" · "+cellName(later)
    : row.description+". "+movement[0].toUpperCase()+movement.slice(1);
  return {...row,status:"different",description};
}

function compare(token: Token, context: string, reading: Parse, company: Company, derived: Derived[], hasYear: boolean, direction?: 1 | -1): DraftFigure {
  const {raw,start,end,refs} = token;
  const base = {raw,start,end,context};
  function none(words: string, message = "I don't read", suffix = ""): DraftFigure {
    return {...base,status:"no_cell",description:'No cell. '+message+' "'+(words.trim() || raw)+'"'+(suffix ? " "+suffix : "")+"."};
  }
  if ("unknown" in reading) return none(reading.unknown,reading.message,reading.suffix);
  if (!reading.year && hasYear) return {...base,status:"no_cell",description:"No cell. No fiscal year in this sentence."};
  const {metric,ratio,approximate} = reading;
  const sign = direction ?? reading.sign;
  const year = reading.year ?? latestYear(company);
  const note = notice(reading.year,year,approximate,raw);
  const {number} = token;
  if (!number || number.percent !== !!ratio) return none(raw,"No matching unit for");
  if (number.signed && sign && number.value !== 0 && Math.sign(number.value) !== sign) return none(raw,"Conflicting signs for");
  // Do not choose a concept by the printed magnitude. The source year
  // must disambiguate a generic name before we look at its value.
  if (reading.alias) {
    const sales = reading.alias === "sales";
    const matches = company.facts.filter(f=>f.fiscalYear===year && (sales
      ? f.metric==="revenue" : ["gross_profit","operating_income","net_income"].includes(f.metric)));
    const labels = [...new Set(matches.map(f=>sales ? f.tag : METRIC_LABELS[f.metric].toLowerCase()))];
    if (labels.length>1) return none(reading.alias,"Ambiguous measure","could mean "+labels.join(" or "));
  }
  const cell = resolve(company,{...reading,year},derived);
  if (!cell) return none(reading.end ?? "FY"+year+" "+METRIC_LABELS[metric],"No filing data for");
  const missing = refs.find(ref => !cited(ref,cell.inputs));
  if (missing !== undefined) return none(missing,"No matching source for");
  if (reading.role === "suffix" && !number.signed && !sign) {
    return {...base,status:"no_cell",description:'No cell. Give "a change of" a + or − sign.'};
  }
  const {places} = number;
  const value = sign ? sign*Math.abs(number.value) : number.value;
  // A verb still asserts a direction at 0%. A signed numeral alone does not.
  const stated = direction ?? Math.sign(value);
  const wrongSign = stated !== 0 && stated !== Math.sign(cell.value);
  const magnitudeMatches = matchesAtPrecision(value,cell.value,places,false);
  const same = magnitudeMatches && !wrongSign;
  const growth = ratio?.endsWith("_growth");
  let result: string;
  if (magnitudeMatches && wrongSign) {
    const magnitude = raw.replace(/[-+−()]/g,"").trim();
    const match = magnitude+" matches the filing"+(approximate ? " at this precision" : "")+", but ";
    if (growth) {
      const name = metricName(METRIC_LABELS[metric]);
      result = `Wrong direction. ${match}${name} ${movementVerb(cell.value)} from FY${cell.inputs[1].fiscalYear}.`;
    } else {
      result = `Wrong sign. ${match}${metricName(cell.label)} was ${cell.value < 0 ? "negative" : "positive"}.`;
    }
  } else {
    result = verdict(cell,value,places,same,approximate);
    if (growth && wrongSign) {
      const trend = cell.value > 0 ? "up" : cell.value < 0 ? "down" : "unchanged";
      result += " ("+trend+" from FY"+cell.inputs[1].fiscalYear+")";
    }
  }
  return {...base,metric,fiscalYear:year,cell,status:same ? "same" : "different",
    description:note+result+" · "+cellName(cell)};
}

function unread({raw,start,end}: Token, context: string, description: string): DraftFigure {
  return {raw,start,end,context,status:"no_cell",description};
}

function baseReason(base: number, target: number) {
  if (base > target) return `No cell. FY${base} comes after FY${target}, so it can't be the starting year.`;
  if (base === target) return `No cell. The starting year must come before FY${target}.`;
  return `No cell. FY${target} growth uses FY${target-1}. You gave FY${base}.`;
}

const directions = words("rose|grew|increased|climbed|fell|declined|decreased|dropped|up|down|increase|decrease","gi");
const thirdPerson = words("their|they|the company");

// Keep the words between amounts intact. Only these four complete shapes
// can assign a direction. Plain statements still use the local year rules.
function checkSentence(clauses: Clause[], parts: string[], tokens: Token[], context: string, company: Company, derived: Derived[], hasYear: boolean, headingYear?: number): DraftFigure[] {
  const row = (r: Parse,i: number, direction?: 1 | -1) => compare(tokens[i],context,r,company,derived,hasYear,direction);
  // A heading can supply a missing subject year, never a comparison
  // endpoint. A year on the item itself takes precedence. Citations are
  // already gone, and a growth base names only the previous year.
  if (headingYear) {
    const tail = clauses.at(-1)!.right;
    const content = [...clauses.map(c=>c.left),tail.slice(0,growthPeriod(tail)?.index)].join(" ");
    if (content.search(fiscalYearToken) < 0) clauses[0].left = "FY"+headingYear+" "+clauses[0].left;
  }
  const body = [...clauses.map(c=>c.left),clauses.at(-1)!.right];
  const words = body.join(" ").match(directions);
  if (!words) {
    return addresses(clauses,company,tokens.map(t=>({raw:t.raw,percent:t.number?.percent}))).map((r,i)=>row(r,i));
  }

  // Explain failed templates without using individual phrases to grant cells.
  const reject = (description?: string) => {
    if (!description && body.some(s=>/\bup to\b/i.test(s))) description = 'No cell. "up to" gives a limit.';
    if (!description && body.slice(1).some(s=>/^(?:(?:basis|percentage) )?points?\b/i.test(s))) {
      description = "No cell. I don't check changes in points.";
    }
    const reason = description ?? `No cell. I check "${words[0]}" only in a sentence with one move.`;
    return tokens.map(t=>unread(t,context,reason));
  };
  if (words.length !== 1 || tokens.length > 2) return reject();
  const head = clauses[0].left;
  const tail = clauses.at(-1)!.right;
  const word = words[0].toLowerCase();
  const sign = /^(rose|grew|increased|climbed|up|increase)$/.test(word) ? 1 : -1;
  const predicate = head.match(/^(.*?) (\w+)(?: (by|to|from))?$/i);
  const verb = predicate?.[2].toLowerCase() === word && !/^(increase|decrease)$/.test(word) ? predicate : undefined;
  const prep = verb?.[3]?.toLowerCase();
  if (prep && (word === "up" || word === "down")) return reject();
  const gap = clauses[1]?.left.match(/^(?:(.*?)(?:, *| ))?(to|from|up from|down from|(up|down|grew|rose|fell|declined|an increase of|a decrease of))$/i);
  if (clauses[1] && !gap) return reject();
  const between = gap?.[1] ?? "";
  const join = gap?.[2].toLowerCase();
  const subject = verb && (word === "up" || word === "down") ? verb[1].replace(/ was$/i,"") : verb?.[1];
  const claim = (right: string) => readClaim({left:subject ?? head,right,bare:!!verb},company);
  const at = (r: Reading,i: number, direction?: 1 | -1) => row({...r,approximate:!!clauses[i].marker},i,direction);

  // D1: "rose to X". D2: "rose from Y to X", "rose to X from Y"
  // or "X, up from Y". Only the first form of D2 puts the base first.
  const baseFirst = prep === "from" && join === "to";
  const baseLast = (prep === "to" && join === "from") || (!verb && (join === "up from" || join === "down from"));
  if ((prep === "to" && !join) || baseFirst || baseLast) {
    const level = claim(baseLast ? between : tail);
    if ("unknown" in level) return tokens.length === 1 ? [row(level,0)] : reject();
    if (level.baseYear || level.role) return reject();
    const i = baseFirst ? 1 : 0;
    const current = at(level,i);
    const cell = current.cell;
    let base: DraftFigure | undefined;
    if (baseFirst || baseLast) {
      const date = baseFirst ? between : tail;
      const year = fiscalDate(date);
      if ((date && !year) || level.ratio?.endsWith("_growth")) return reject();
      if (!year || !level.year) return reject("No cell. Give both amounts a fiscal year.");
      if (year >= level.year) return reject(baseReason(year,level.year));
      base = at({...level,year,end:undefined},1-i);
      if (!base.cell) return reject(base.description);
    }
    if (!cell) return reject(current.description);
    const prior = base?.cell ?? resolve(company,{metric:level.metric,ratio:level.ratio,year:cell.fiscalYear-1},derived);
    if (!prior) return [row({unknown:"FY"+(cell.fiscalYear-1),message:"No prior filing for"},i)];
    const detailed = distinguish(cell,prior);
    if (detailed) {
      for (const [n,figure] of [[i,current],[1-i,base]] as const) {
        if (!figure || figure.status !== "same") continue;
        const {value,places} = tokens[n].number!;
        const filed = figure.cell!;
        const approx = !!clauses[n].marker;
        figure.description = notice(level.year,filed.fiscalYear,approx,figure.raw)+
          verdict(filed,value,places,true,approx)+" · "+cellName(filed);
      }
    }
    const loss = level.sign === -1;
    const change = (cell.value-prior.value)*(loss ? -1 : 1);
    const result = Math.sign(change) === sign ? current
      : wrongDirection(current,prior,loss,change,level.year,!!clauses[i].marker,detailed);
    return !base ? [result] : baseFirst ? [base,result] : [result,base];
  }

  // G1/G2: "grew R [to X]" or "X, up R". Only R may name a base.
  const rateFirst = verb && (!prep || prep === "by") && (!join || join === "to");
  const rateLast = !verb && !!gap?.[3];
  if (!rateFirst && !rateLast) return reject();
  // A wrapped rate needs the comma linking it to the level. Without
  // that link neither line can stand alone as a dated move.
  if (rateLast && /[\r\n\u2028\u2029]/.test(parts[1]) && !parts[1].includes(",")) return reject();
  const i = rateLast ? 1 : 0;
  const rateTail = rateFirst && join ? between : tail;
  const period = growthPeriod(rateTail,true);
  const afterRate = period?.target ?? rateTail.slice(0,period?.index);
  const afterLevel = rateLast ? between : join ? tail : "";
  if (afterRate && afterLevel) return reject();
  const level = claim(afterRate || afterLevel);
  if ("unknown" in level) return tokens.length === 1 && tokens[0].number ? [row(level,0)] : reject();
  if (level.ratio || level.sign) return reject();
  if (period?.base) {
    if (!level.year) return reject("No cell. Give the fiscal year for the growth rate.");
    if (period.base !== level.year-1) return reject(baseReason(period.base,level.year));
  }
  if (!tokens[i].number?.percent || (join && tokens[1-i].number?.percent !== false)) return reject();
  const rate = at({...level,ratio:level.metric+"_growth"},i,sign);
  if (!rate.cell) return reject(rate.description);
  if (!join) return [rate];
  const amount = at(level,1-i);
  if (!amount.cell) return reject(amount.description);
  return rateLast ? [amount,rate] : [rate,amount];
}

// A final initial in an initialism is also a single letter.
const abbreviation = /(?<![\p{L}\p{N}_'’)&-])(?:\p{L}|adj|est|incl|excl|ex|approx|vs|no|inc|corp|ltd|co|e\.g|i\.e|fy|q)$/iu;
const punctuation = /[!?](?=\s|$)|\.(?=\s|$)|$/gu;
// Single bullet glyph, or a parenthesized / punctuated enumerator.
// Keep a leading sign with its amount, and a wrapped move with its claim.
const contact = /(?:\+?\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g;
const marker = /^(?:[\p{Pd}\p{So}*·o]|(?=[\u2000-\u206F])\p{Po}|(?:\((?:\d+|[a-z]|[ivxlcdm]+)\)|(?:\d+|[a-z]|[ivxlcdm]+)[.)]))\s+/iu;
const markdown = /^#+\s+/;

function* stops(text: string) {
  for (const p of text.matchAll(punctuation)) {
    const left = text.slice(0,p.index);
    if (p[0] === "." && /^\s+\p{Lu}/u.test(text.slice(p.index+1))) {
      let i = left.length;
      while (i && !/\s/.test(left[i-1])) i--;
      if (title.test(left.slice(i))) continue;
    }
    if (p[0] === "." && /\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)$/i.test(left) && /^ +\d/.test(text.slice(p.index+1))) continue;
    // A trailing designation on a multiword sentence can end it. A
    // leading initial and a dotted initialism remain abbreviations.
    if (p[0] !== "." || !abbreviation.test(left) || /\w+ +\w+ +[A-Z]$/.test(left)) yield p;
  }
}

const postscript = /^p\.s\.(?:\s+|$)/i;
// A quote consumes its marker and at most one following space.
// Any remaining whitespace is the indent *inside* the reply.
const quotePrefix = /^(?:[ \t]*> ?)+/gm;

function lineInfo(raw: string, start: number, sequence: boolean, depth: number, indent: number) {
  const line = raw.trim();
  const prefix = line.search(contact)===0 ? "" : line.match(marker)?.[0] ?? "";
  // A dotted abbreviation is a marker only in an actual enumeration.
  const mark = prefix.trimEnd();
  const ambiguous = mark.endsWith(".") && abbreviation.test(mark.slice(0,-1));
  const bullet = ambiguous && !sequence || line.slice(prefix.length).search(directions) === 0 ? "" : prefix;
  const content = line.slice(bullet.length);
  const body = content.replace(postscript,"");
  const offset = start + raw.indexOf(line) + line.length - body.length;
  const {tokens} = tokenize(body,offset);
  const identifier = tokens.length > 0 && tokens.every(t=>/^\d+$/.test(t.raw)) && numberedLabel(body);
  const figure = tokens.length > 0 && !identifier;
  const md = markdown.test(body);
  const first = body.replace(/^[\s(\[—–]+/,"");
  const fresh = figure && (!/^\p{Ll}/u.test(first) || /[,;:]\s+\p{Lu}/u.test(first)) && first.search(directions) !== 0;
  const stop = !!stops(body).next().value?.[0];
  const connector = body.split(/\s+/).at(-1)!.search(directions) === 0 ||
    /(?:[,–—-]|\b(?:and|or|but|for|from|of|to|with|was|were|is|are|the|in|at)|\p{Sc})$/iu.test(body);
  const field = bullet && /:\s+\S/.test(body);
  const label = !figure && !field && (md || !stop && (!connector || body.search(directions)>=0));
  const ended = /[!?]$/.test(body) || (body.endsWith(".") && !abbreviation.test(body.slice(0,-1)));
  return {body,offset,figure,stop,label,connector,ended,fresh,
    mark:!!bullet || md,depth,ps:body !== content,indent,amountFirst:tokens[0]?.start === offset};
}

type Group = {notes: Note[]; headings: Note[]; relatives?: Group[]};
type Unit = ReturnType<typeof tokenize> & {
  context: string; offset: number; group: Group; year?: number; unknown?: string;
};

// Attach notes to structural groups, not to whichever number we last saw.
// A list shares its introduction. Each item has its own paragraph notes.
function segment(draft: string, company: Company) {
  // Mask only the reply marks. Whitespace has the same width as the
  // original prefix, so wrapped amounts and highlights keep their offsets.
  const replies = new Map<number,string>();
  const unquoted = draft.replace(quotePrefix,(prefix,offset:number)=>{
    replies.set(offset,prefix);
    return " ".repeat(prefix.length);
  });
  const mail = mailBody(unquoted,company);
  const text = mail.text;
  const sequence = (text.match(/^[ \t]*\p{L}\.\s/gmu)?.length ?? 0)>1;
  const layout = text.replace(/(\b(?:fy|fiscal(?: year)?)[ \t]*)(\r\n|[\r\n\u2028\u2029])(?=[ \t]*(?:year\s+)?['’]?\d{2}(?:\d\d)?\b)/gi,
    (_,head,breaks)=>head+" ".repeat(breaks.length));
  const lines = Array.from(layout.slice(mail.start).matchAll(/[^\r\n\u2028\u2029]+/g),
    m=>{
      const at = mail.start+m.index;
      const prefix = replies.get(at) ?? "";
      const indent = m[0].slice(prefix.length).match(/^[ \t]*/)![0].replaceAll("\t","    ").length;
      return lineInfo(m[0],at,sequence,prefix.split(">").length-1,indent);
    }).filter(line=>line.body);
  // Quoting a whole draft adds no reply boundary within it.
  const baseDepth = lines.reduce((min,l)=>Math.min(min,l.depth),Infinity);
  const sentences: Unit[] = [];
  const pointers: Note[] = [];
  // A pointer applies to the entire line, including sentences on either
  // side. Keep offsets so we can share just its unread fragments.
  const pointed = new Uint8Array(text.length);
  for (const {body,offset} of lines) if (points(body)) pointed.fill(1,offset,offset+body.length);
  function record(notes: Note[], note: Note) {
    notes.push(note);
    if (pointed[note.offset] || points(note.text)) pointers.push(note);
  }
  let group: Group = {notes:[],headings:[]};
  let start: number | undefined, claim = false, list = false;
  let prior = mail.start;
  const add = (text:string,offset:number,heading=false) => {
    if (neutral(text)) return;
    // A quote prefix in a hard wrap is not part of either source span.
    for (const note of spans({text,offset})) record(heading ? group.headings : group.notes,note);
  };
  function spans(note: Note): Note[] {
    if (!/[\r\n\u2028\u2029]/.test(note.text)) return [note];
    // Split highlights only after deciding whether the whole passage
    // points to figures. Its wrapped lines share that scope.
    if (points(note.text)) pointed.fill(1,note.offset,note.offset+note.text.length);
    const source = draft.slice(note.offset,note.offset+note.text.length);
    return Array.from(source.matchAll(/[^\r\n\u2028\u2029]+/g),m=>{
      const text = m[0].replace(quotePrefix,"").trim().replace(postscript,"");
      return {text,offset:note.offset+m.index+m[0].indexOf(text)};
    }).filter(n=>n.text);
  }
  const ancestors: {indent:number; group:Group}[] = [];
  const titles: Note[] = [];
  function finish(end: number) {
    if (start===undefined) return;
    const block = text.slice(start,end);
    let at = 0;
    for (const stop of stops(block)) {
      const raw = block.slice(at,stop.index);
      const context = raw.trim().replace(postscript,"");
      const offset = start+at+raw.indexOf(context);
      at = stop.index+stop[0].length;
      if (!context) continue;
      const parsed = tokenize(context,offset);
      if (parsed.tokens.every(t=>/^\d+$/.test(t.raw)) && (!parsed.tokens.length || numberedLabel(context))) {
        add(context,offset);
        continue;
      }
      // Resolve a year from the nearest dated heading. Older labels
      // stay visible, even when a new date supplies the cell.
      const dated = group.headings.findLast(h=>h.text.search(fiscalYearToken)>=0);
      const dates = dated?.text.match(fiscalYearToken) ?? [];
      const year = dates.length===1 ? fiscalDate(dates[0]) : undefined;
      const relative = group.headings.find(h=>/\byear (?:before|after)\b/i.test(h.text));
      const unknown = relative?.text ?? (dates.length>1 && context.search(fiscalYearToken)<0 ? group.headings.map(h=>h.text).join("\n") :
        mail.conflict(context) ?? (thirdPerson.test(context) ? priorName(text.slice(prior,offset),company) : undefined));
      sentences.push({...parsed,context,offset,group,year,unknown});
    }
    start = undefined;
    claim = false;
  }
  const gap = (a:typeof lines[number],b:typeof lines[number]) =>
    /[\n\r\u2028\u2029][ \t]*[\n\r\u2028\u2029]/.test(text.slice(a.offset+a.body.length,b.offset).replaceAll("\r\n","\n"));
  for (const [i,line] of lines.entries()) {
    const prev = lines[i-1], next = lines[i+1];
    const blank = prev && gap(prev,line);
    const separated = next && gap(line,next);
    const signoff = (next?.ps || next?.depth > line.depth) && closing.test(line.body.split(",",1)[0]);
    const isolated = (!prev || blank) && separated && !signoff && (!line.mark || markdown.test(line.body)) && !line.figure &&
      !/[.!?]$/.test(line.body) && !neutral(line.body);
    const continuation = prev && !blank && (/[’']s$/i.test(prev.body) || prev.connector &&
      (line.amountFirst || /^(?:fy|fiscal)\s*['’]?\d+ (?:was|were|is|are)\b/i.test(line.body)));
    const independent = !continuation && (line.fresh && (claim || prev?.stop || prev?.mark) ||
      line.depth > baseDepth && line.figure && claim && (line.body.search(fiscalYearToken)===0 || line.body.includes(":")));
    const label = line.label && !/^(?:was|were|is|of|at|to)\b/i.test(next?.body ?? "") &&
      next?.body.search(directions) !== 0;
    const standalone = line.body.endsWith(":") || markdown.test(line.body) ||
      line.body.search(fiscalYearToken)>=0 || /^\p{Lu}[\p{L}\p{M}]*$/u.test(line.body);
    const lead: boolean = next?.mark && !separated && line.indent<=next.indent &&
      (!line.mark || !list && line.label && line.indent===next.indent) &&
      (!list || blank || line.indent===next.indent && (line.body.endsWith(":") || line.body.search(fiscalYearToken)>=0));
    const heading: boolean = isolated || !line.figure && !continuation && (markdown.test(line.body) || lead ||
      (label || line.body.endsWith(":")) && next && !line.mark && (!claim || blank) && (!list || blank || standalone) &&
      !separated && (line.body.endsWith(":") || next.fresh || next.label || next.mark || next.figure && standalone));
    const after = prev && prev.offset+prev.body.length;
    const unit = /^(?:thousand|million|billion|trillion|dollars?|usd|percent|[kmbt])\b/i;
    const wrap = /^(?:in|for|of|to|from|loss|profit|growth|change|year|over|vs|versus|at|as|with|and|or|but|on)\b/i;
    if (blank || line.mark || prev?.ended || independent || heading ||
        prev && !continuation && (prev.depth !== line.depth ||
          header.test(line.body) || header.test(prev.body)) ||
        claim && !line.figure && !prev?.connector && !unit.test(line.body) && line.body.search(fiscalYearToken)<0 &&
        line.body.search(directions)<0 && !wrap.test(line.body)) {
      finish(after ?? line.offset);
    }
    if (blank || isolated || heading && list || line.mark && !heading) {
      // Paragraph notes reset independently of titles. An introduction
      // belongs to its list, including subheadings and children.
      const keep = line.mark ? !blank || list || !group.notes.length :
        list ? heading : blank && (!prev.figure && !group.notes.length || /[:=—–]/.test(line.body));
      const headings = keep ? [...group.headings] : [...titles];
      group = {notes:[],headings};
      prior = line.offset;
      list = !heading && line.mark;
    }
    if (!list) ancestors.length = 0;
    if (heading) {
      if (isolated || markdown.test(line.body)) {
        const title = {text:line.body,offset:line.offset};
        titles.push(title);
        record(group.headings,title);
      } else add(line.body,line.offset,true);
      continue;
    }
    if (line.mark) {
      list = true;
      // Link items in both directions, never across sibling branches.
      while (ancestors.length && ancestors.at(-1)!.indent >= line.indent) ancestors.pop();
      for (const parent of ancestors) {
        (parent.group.relatives ??= []).push(group);
        (group.relatives ??= []).push(parent.group);
      }
      ancestors.push({indent:line.indent,group});
    }
    start ??= line.offset;
    claim ||= line.figure;
  }
  finish(text.length);
  const hasYear = sentences.some(s=>s.year || s.bareYear || s.group.headings.some(h=>/\b(?:19|20)\d\d\b/.test(h.text)) || s.context.search(fiscalYearToken)>=0 ||
    /\byear ended\s+(?:(?:[a-z]+\s+\d{1,2},?|\d{1,2}\s+[a-z]+)\s+)?\d{4}\b/i.test(s.context));
  // Envelope dates cannot date a body claim. Keep financial figures
  // in a subject, but skip ordinary numbers such as meeting lengths.
  const headers = mail.headers.flatMap(h=>tokenize(h.text,h.offset).tokens
    .filter(t=>!/^(?:subject|re):/i.test(h.text) || /[\p{Sc}\p{L}%]/u.test(t.raw) ||
      /\p{Sc}\s*$/u.test(h.text.slice(0,t.start-h.offset)) || mentionsMeasure(h.text))
    .map(t=>unread(t,h.text,"No cell. This figure is in an email header.")));
  return {sentences,pointers,hasYear,record,spans,subjects:mail.subjects,headers};
}

function annotate(row: DraftFigure, own: Note[], nearby: Note[], notice: string) {
  if (!row.cell || !own.length && !nearby.length) return;
  row.unread = [...own,...nearby].map(n=>n.text);
  const label = " · "+cellName(row.cell);
  const comparison = row.description.replace(label,"").replace("Same as filing","Number matches the filing")
    .replace("Different","Number differs");
  const quote = own.length ? '. Not read: '+own.map(n=>'"'+n.text+'"').join(", ") : "";

  row.description = comparison.replace(/\.$/,"")+quote+(nearby.length ? notice : "")+label;
}

export function checkDraft(text: string, company: Company, view: "editor" | "mcp" = "editor"): DraftReport {
  const notice = view==="editor" ? ". Unread text nearby, listed above." : ". Unread text nearby.";
  const {sentences,hasYear,pointers,record,spans,subjects,headers} = segment(text,company);
  let derived: Derived[] | undefined;
  // Repeated sentences in one paragraph can reuse a successful reading.
  // Copy positions from this occurrence before attaching any nearby text.
  let previous: {group:Group; year?:number; rows:DraftFigure[]} | undefined;
  const checked = sentences.map(({tokens,parts,context,offset,group,bareYear,unknown,year})=>{
    if (!unknown && previous?.group===group && previous.year===year && previous.rows[0].context===context) {
      const rows = previous.rows.map((row,i)=>({...row,start:tokens[i].start,end:tokens[i].end}));
      return {rows,own:[],group,local:[]};
    }
    const own = surround(parts,company,directions,offset,tokens.at(-1)!.end).flatMap(spans);
    if (tokens.some(t => t.number?.percent)) derived ??= derivedValues(company);
    const rows = unknown || bareYear ? tokens.map(t=>unread(t,context,unknown
      ? `No cell. I don't read "${unknown}".` : `No cell. Write "FY${bareYear}" for a fiscal year.`))
      : checkSentence(prepare(parts),parts,tokens,context,company,derived ?? [],hasYear || group.notes.some(n=>n.text.search(fiscalYearToken)>=0),year);
    // Other parsed cores are accounted for. Pass on only the unread
    // portions, or the whole sentence if the core itself failed.
    const local = rows.some(r=>!r.cell) ? spans({text:context,offset}) : own;
    previous = local.length ? undefined : {group,year,rows};
    for (const note of local) record(group.notes,note);
    return {rows,own,group,local};
  });
  const figures = headers;
  const summary = {figures:headers.length,same:0,different:0,no_cell:headers.length,unread:0};
  const shared = new Set<Note>();
  const inOrder = (a:Note,b:Note) => a.offset-b.offset;
  for (const {rows,own,group,local} of checked) {
    const related = group.relatives?.flatMap(g=>g.notes) ?? [];
    const notes = [...new Set([...group.notes,...related,...pointers])]
      .filter(n=>!local.includes(n) && !group.headings.includes(n)).sort(inOrder);
    for (const row of rows) {
      if (row.cell) {
        const headings = group.headings.filter(h=>fiscalDate(h.text.replace(markdown,"").replace(/^\*\*(.+)\*\*$/,"$1"))!==row.fiscalYear);
        const nearby = [...notes,...subjects,...headings];
        for (const note of nearby) shared.add(note);
        annotate(row,own,nearby,notice);
      }
      row.raw = text.slice(row.start,row.end);
      figures.push(row);
      summary.figures++;
      summary[row.status]++;
      if (row.unread) summary.unread++;
    }
  }
  return {figures,summary,nearby:[...shared].sort(inOrder)};
}
