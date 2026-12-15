import { CITATION, matchesAtPrecision } from "./check.ts";
import { fmtMoney, fmtPct } from "./brief.ts";
import { addresses, aliases, fiscalDate, fiscalYearToken, growthPeriod, measures, prepare, readClaim, surround, type Parse, type Reading } from "./draft-grammar.ts";
import { qualifies, documentName, numberedLabel, calendarDate } from "./draft-context.ts";
import { mailBody } from "./draft-mail.ts";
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
};
type Summary = { figures: number; same: number; different: number; no_cell: number };
export type DraftReport = { figures: DraftFigure[]; summary: Summary };
export const summaryText = (s: Summary) => s.same+" same · "+s.different+" different · "+s.no_cell+" no cell";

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

const directions = /\b(?:rose|grew|increased|climbed|fell|declined|decreased|dropped|up|down|increase|decrease)\b/gi;

// Keep the words between amounts intact. Only these four complete shapes
// can assign a direction. Plain statements still use the local year rules.
function checkSentence(parts: string[], tokens: Token[], context: string, company: Company, derived: Derived[], hasYear: boolean, headingYear?: number): DraftFigure[] {
  const row = (r: Parse,i: number, direction?: 1 | -1) => compare(tokens[i],context,r,company,derived,hasYear,direction);
  const clauses = prepare(parts);
  for (const text of surround(clauses,company,directions)) {
    const word = qualifies(text,company);
    if (word) return tokens.map(t=>unread(t,context,'No cell. I don\'t read "'+word+'" in "'+text+'".'));
  }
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
const punctuation = /[!?](?=\s|$)|\.(?=\s+[\p{Lu}\p{Sc}\d]|\s*$)|$/gu;
// Single bullet glyph, or a parenthesized / punctuated enumerator.
// Keep a leading sign with its amount, and a wrapped move with its claim.
const marker = /^(?:[\p{Pd}\p{So}*·>o]|(?=[\u2000-\u206F])\p{Po}|(?:\((?:\d+|[a-z]|[ivxlcdm]+)\)|(?:\d+|[a-z]|[ivxlcdm]+)[.)]))\s+/iu;
const markdown = /^#+\s+/;

type Scope = {year?:number; label?:string; unknown?:string};
function describesMove(label:string) {
  return label.match(directions)?.some(word=>!/^(?:up|down)$/i.test(word) ||
    !numberedLabel(label) || /^(?:up|down)\b/i.test(label)) ?? false;
}
function heading(label: string): Scope {
  const dates = Array.from(label.matchAll(fiscalYearToken), m=>m[0]);
  const move = describesMove(label);
  return dates.length > 1 || move || /^#+ .*?[.?!]$/.test(label)
    ? {unknown:label} : {label,year:dates.length ? fiscalDate(dates[0]) : undefined};
}

function* stops(text: string) {
  for (const p of text.matchAll(punctuation)) {
    const left = text.slice(0,p.index);
    if (p[0] === "." && /\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)$/i.test(left) && /^ +\d/.test(text.slice(p.index+1))) continue;
    if (p[0] !== "." || !abbreviation.test(left) || /\b(?:plant|site|room|building|office|suite|company) [A-Z]$/i.test(left)) yield p;
  }
}

function lineInfo(raw: string, start: number, multiline: boolean) {
  const line = raw.trim();
  const prefix = line.match(marker)?.[0] ?? "";
  const initial = !multiline && /^[A-Z]\. /.test(line);
  const bullet = initial || line.slice(prefix.length).search(directions) === 0 ? "" : prefix;
  const body = line.slice(bullet.length);
  const offset = start + raw.indexOf(line) + bullet.length;
  const {tokens,bareYear} = tokenize(body,offset);
  const identifier = tokens.length > 0 && tokens.every(t=>/^\d+$/.test(t.raw)) && numberedLabel(body);
  const figure = tokens.length > 0 && !identifier;
  const md = markdown.test(body);
  const first = body.replace(/^[\s(\[—–]+/,"");
  const fresh = figure && !/^\p{Ll}/u.test(first) && first.search(directions) !== 0;
  const stop = !!stops(body).next().value?.[0];
  const connector = body.split(/\s+/).at(-1)!.search(directions) === 0 ||
    /(?:[,–—-]|\b(?:and|or|but|for|from|of|to|with|was|were|is|are|the|in|at)|\p{Sc})$/iu.test(body);
  const field = bullet && /:\s+\S/.test(body);
  const label = !figure && !field && (md || !stop && (!connector || body.search(directions)>=0));
  const ended = /[!?]$/.test(body) || (body.endsWith(".") && !abbreviation.test(body.slice(0,-1)));
  return {body,offset,figure,bareYear,stop,label,identifier,connector,ended,fresh,
    mark:!!bullet || md,indented:/^[ \t]/.test(raw),amountFirst:tokens[0]?.start === offset};
}

type Note = {kind:"under"|"note"; text:string};
type Unit = ReturnType<typeof tokenize> & Scope & {context:string; notes:Note[]};

// People making requests, reporting their actions or promising a follow-up
// do not describe the amounts. A figure subject or a fragment can do so.
const personal = /^(?:(?:can|could|would|will|may|should|do|did|are|have|shall) +)?(?:I|we|you|he|she|they|let|please|pull|read|replace|get|send|call|ask|tell|bring|check|share|confirm|ignore|scratch|talk|thanks?|regards|best(?=$|,)|hello|hi|congrats|congratulations|will(?! be)|happy|looking|hope|(?:good|great) +\w+ing|following up)\b/i;
const points = /\b(?:above|below|attached|following(?! up))\b/i;
const allFigures = /\b(?:everything|all (?:figures|numbers|amounts)|throughout|in this (?:note|email|message|draft))\b/i;
const reference = /\b(?:above|below|attached|following|figures?|numbers?|amounts?|results?|values?|totals?|both|all|everything|these|those|this|that|it|which|note)\b/i;

function aboutFigures(text:string,question=false) {
  if (allFigures.test(text) || /^please note\b/i.test(text)) return true;
  if (personal.test(text) || question) return false;
  // Keep subjectless fragments, but not other subjects with a predicate.
  const subject = text.match(/^([^,]+?)\s+(?:is|are|was|were|has|have|will|would|could|wants?|needs?|builds?|says?)\b/i)?.[1];
  return !subject || reference.test(subject) || points.test(text) && /\b(?:is|are|were|was) +\w+ed\b/i.test(text);
}

// One context rule, in source order. A heading (including its year)
// covers a run of items across any gaps, until prose or a new heading.
// A figureless fragment or note about numbers goes to preceding claims
// in the paragraph, or leads its claims if none precede it. A direct
// reference goes backward (above), forward (below/following), or across
// the whole draft (everything, attached, all figures, subject). Never cross a blank
// with an ordinary note. A wrap inside a claim stays in its grammar.
function segment(original: string, company: Company) {
  const mail = mailBody(original,company,line=>!!qualifies(line,company),
    s=>tokenize(s,0).tokens.length>0 || describesMove(s));
  const text = mail.body.replace(/(\b(?:fy|fiscal(?: year)?)[ \t]*)(\r\n|[\r\n\u2028\u2029])(?=[ \t]*(?:year\s+)?['’]?\d{2}(?:\d\d)?\b)/gi,
    (_,head,breaks)=>head+" ".repeat(breaks.length));
  const multiline = /[\r\n\u2028\u2029]/.test(text.trim());
  const lines = Array.from(text.slice(mail.start).matchAll(/[^\r\n\u2028\u2029]*(?:\r\n|[\r\n\u2028\u2029]|$)/g),
    m=>lineInfo(m[0],mail.start+m.index,multiline));
  const sentences: Unit[] = [];
  const forward: Note[] = Array.from(original.matchAll(/^[ \t]*Subject:[ \t]*(.+)$/gim),m=>({kind:"under",text:m[1]}));
  let scope: Scope = {}, start: number | undefined, claim = false;
  let paragraph = 0, run = 0, lead: Note[] = [], marked = false;
  function note(value:string,question=false) {
    const text = value.trim();
    if (!text || /^subject:/i.test(text) || !aboutFigures(text,question)) return;
    const pointer = text.match(points)?.[0].toLowerCase() ?? allFigures.test(text);
    const back = pointer === "above", ahead = pointer === "below" || pointer === "following";
    const group = /^(?:both|all|these|those|figures|numbers|amounts)\b/i.test(text);
    const first = pointer ? 0 : group ? run : paragraph;
    if (!ahead) for (let i=first;i<sentences.length;i++) sentences[i].notes.push({kind:"note",text});
    if (pointer && !back) forward.push({kind:"under",text});
    if (!pointer && first === sentences.length) lead.push({kind:"under",text});
  }
  function finish(end: number) {
    if (start === undefined) return;
    const block = text.slice(start,end);
    let at = 0;
    for (const stop of stops(block)) {
      const unit = block.slice(at,stop.index);
      const parsed = tokenize(unit,start+at);
      const context = unit.trim();
      const identifier = sentences.length>paragraph && parsed.tokens.every(t=>/^\d+$/.test(t.raw)) && numberedLabel(context);
      if (parsed.tokens.length && !identifier) {
        const notes = [...lead,...forward];
        let trailing = "";
        const suffix = parsed.parts.at(-1)!;
        const wrap = suffix.search(/[\r\n\u2028\u2029]/);
        if (wrap >= 0) {
          const note = suffix.slice(wrap).trim();
          // Wrapped dates, units and predicates belong to the claim.
          if (note && note.search(fiscalYearToken)<0 && note.search(directions)<0 &&
              !/^(?:will be|in|for|per|of|to|from|loss|profit|growth|change|year|over|vs|versus|at|as|with|and|or|but|on)\b/i.test(note)) {
            trailing = note;
            parsed.parts[parsed.parts.length-1] = suffix.slice(0,wrap);
          }
        }
        sentences.push({...parsed,context,...scope,notes,unknown:scope.unknown ?? mail.conflict(context)});
        if (trailing) note(trailing,stop[0]==="?");
      } else note(context,stop[0]==="?");
      at = stop.index+stop[0].length;
    }
    start = undefined;
    claim = false;
  }

  for (let i=0;i<lines.length;i++) {
    const line = lines[i];
    const prev = lines[i-1];
    if (!line.body) {
      finish(line.offset);
      paragraph = run = sentences.length;
      lead = [];
      while (lines[i+1] && !lines[i+1].body) i++;
      const next = lines[i+1];
      if (!next?.mark && (marked || !next?.figure || !/[:=—–]/.test(next.body))) scope = {};
      continue;
    }
    if (line.identifier && claim && !prev?.ended && !line.mark) {
      finish(line.offset);
      note(line.body);
      continue;
    }
    const continuation = prev?.connector && (line.amountFirst || /^(?:fy|fiscal)\s*['’]?\d+ (?:was|were|is|are)\b/i.test(line.body));
    const independent = line.fresh && (claim || prev?.stop) && !continuation;
    if (line.mark || prev?.ended || independent) finish(prev ? prev.offset+prev.body.length : line.offset);
    // An unindented closing note belongs to the list, not just its last bullet.
    if (prev?.mark && !line.mark && !line.indented && !line.figure && line.ended) paragraph = run;
    if (marked && !line.mark && prev?.ended && line.stop && !line.indented) {
      scope = {};
      marked = false;
    }
    let j=i+1;
    while (j<lines.length && !lines[j].body) j++;
    const item=lines[j];
    const gap=j>i+1;
    const standalone = !line.figure && markdown.test(line.body);
    // A single sentence introducing bullets is a lead-in, even with a full stop.
    const intro = item?.mark && !line.mark && !line.figure && start===undefined && paragraph===sentences.length &&
      stops(line.body).next().value?.index===line.body.length-1 && aboutFigures(line.body,line.body.endsWith("?"));
    if (standalone || intro || (line.label || gap && !line.figure && !line.stop && start===undefined) &&
        (item?.mark || start===undefined && item?.fresh)) {
      const tail = claim && !line.mark && !line.body.endsWith(":");
      finish(line.offset);
      if (tail) note(line.body);
      if (!tail || !line.indented) {
        const directed = points.test(line.body) || allFigures.test(line.body);
        if (!tail && directed) note(line.body);
        scope = heading(line.body);
        if (directed || /^(?:I|we|you)\b/i.test(line.body)) delete scope.label;
        marked = !!item?.mark;
        paragraph = run = sentences.length;
        lead = [];
      }
      i=j-1;
      continue;
    }
    if (line.mark) {
      // A standalone lead-in can introduce a list. A prose paragraph
      // with multiple sentences ends here, except for explicit pointers.
      if (!prev?.mark) {
        run = sentences.length;
        if (lead.length > 1) lead = [];
      }
      paragraph = sentences.length;
      if (!line.figure && !points.test(line.body) && !allFigures.test(line.body)) continue;
    }
    start ??= line.offset;
    claim ||= line.figure;
  }
  finish(text.length);
  const hasYear = text.search(fiscalYearToken) >= 0 || lines.some(line=>line.bareYear) ||
    /\byear ended\s+(?:(?:[a-z]+\s+\d{1,2},?|\d{1,2}\s+[a-z]+)\s+)?\d{4}\b/i.test(text);
  return {sentences,hasYear};
}

function quote(notes: Note[]) {
  const selected = notes.slice(0,3);
  const limit = Math.floor(44 / selected.length);
  return selected.map(({kind,text})=>{
    const clean = text.replace(/^#+\s+|[.:]+$/g,"").replace(/\s+/g," ").trim();
    const excerpt = clean.length <= limit ? clean : clean.slice(0,limit-1).trimEnd()+"…";
    return ' · '+kind+' "'+excerpt+'"';
  }).join("") + (notes.length>selected.length ? " +"+(notes.length-selected.length) : "");
}

export function checkDraft(text: string, company: Company): DraftReport {
  const figures: DraftFigure[] = [];
  const {sentences,hasYear} = segment(text,company);
  let derived: Derived[] | undefined;
  for (const {tokens,parts,context,bareYear,unknown,label,notes,year} of sentences) {
    if (unknown || bareYear) {
      const reason = unknown ? `No cell. I don't read "${unknown}".` : `No cell. Write "FY${bareYear}" for a fiscal year.`;
      figures.push(...tokens.map(t=>unread(t,context,reason)));
      continue;
    }
    if (tokens.some(t => t.number?.percent)) derived ??= derivedValues(company);
    const rows = checkSentence(parts,tokens,context,company,derived ?? [],hasYear,year);
    if (label) notes.unshift({kind:"under",text:label});
    const explicit = notes.length > 0 && aliases(company).some(n=>context.toLowerCase().startsWith(n+" "));
    for (const [i,row] of rows.entries()) {
      const item = row.cell?.unit === "percent" ? measures.get(row.cell.label.toLowerCase())?.ratio : row.metric;
      let result = row;
      for (const {text,kind} of notes) {
        const word = qualifies(text,company,item,text === label && explicit,kind === "under");
        if (!word) continue;
        result = unread(tokens[i],context,'No cell. I don\'t read "'+word+'" in "'+text+'".');
        break;
      }
      if (result.cell && notes.length) result.description += quote(notes);
      figures.push(result);
    }
  }
  const summary = {figures:figures.length,same:0,different:0,no_cell:0};
  for (const f of figures) summary[f.status]++;
  return {figures,summary};
}
