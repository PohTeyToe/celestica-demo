import { CITATION, matchesAtPrecision } from "./check.ts";
import { fmtMoney, fmtPct } from "./brief.ts";
import { addresses, fiscalDate, growthPeriod, prepare, readClaim, type Parse, type Reading } from "./draft-grammar.ts";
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
const literal = /(?:(?<![\w.])|(?<=\b[a-z]{3})(?=\d))(?:[-+−]\s*)?(?:\(\s*)?(?:(?:usd\s*\$?|us\$|\$)\s*)?(?:\(\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\)(?=[kmbt]))?(?:\s*(?:thousand|million|billion|trillion|bn|mn|[kmbt])\b)?(?:\s*(?:%|percent\b|usd\b|dollars?\b))?\)?/gi;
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
    .replace(/^\s*\[\^?\d+\]:/,blank)
    .replace(/\b\d{4}-\d\d-\d\d\b|\b(?:fy\s*)?\d{4}\s*[/–-]\s*\d{2,4}\b/gi,blank)
    .replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) +\d\d?\b(?:,? +\d{4}\b)?|\bISO +\d+\b/gi,blank)
    .replace(/\b(?:fiscal\s+['’]\d{2}|\d+\s+(?:days?|weeks?|months?|quarters?|years?)|10-[kq]|item \d+)\b/gi,blank);
  const tokens: Token[] = [];
  for (const m of [...masked.matchAll(literal), ...masked.matchAll(spelled)]) {
    let raw = m[0];
    if (/^(?:19|20)\d\d$/.test(raw) || /^\d+$/.test(raw) && /[a-z]/i.test(masked[m.index+raw.length] ?? "")) continue;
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
  return {tokens,parts};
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

function wrongDirection(row: DraftFigure, earlier: FilingCell, loss: boolean, change: number, note: string): DraftFigure {
  const later = row.cell!;
  const verb = movementVerb(change);
  const name = metricName(later.label,loss);
  const shown = loss ? earlier.display.replace(/^-/, "") : earlier.display;
  const movement = name+" "+verb+" from "+shown+" in FY"+earlier.fiscalYear+".";
  const description = row.status === "same"
    ? note+"Wrong direction. "+row.raw+" matches the filing, but "+movement+" · "+cellName(later)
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
  const cell = resolve(company,{...reading,year},derived);
  if (!cell) return none(reading.end ?? "FY"+year+" "+METRIC_LABELS[metric],"No filing data for");
  const missing = refs.find(ref => !cited(ref,cell.inputs));
  if (missing !== undefined) return none(missing,"No matching source for");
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

// Keep the words between amounts intact. Only these four complete shapes
// can assign a direction. Plain statements still use the local year rules.
function checkSentence(parts: string[], tokens: Token[], context: string, company: Company, derived: Derived[], hasYear: boolean): DraftFigure[] {
  const row = (r: Parse,i: number, direction?: 1 | -1) => compare(tokens[i],context,r,company,derived,hasYear,direction);
  const clauses = prepare(parts,company);
  const body = Array.isArray(clauses) ? [...clauses.map(c=>c.left),clauses.at(-1)!.right] : parts;
  const words = body.join(" ").match(/\b(?:rose|grew|increased|climbed|fell|declined|decreased|dropped|up|down|increase|decrease)\b/gi);
  if (!words) {
    if (!Array.isArray(clauses)) return tokens.map((_,i)=>row(clauses,i));
    return addresses(clauses,company,tokens.map(t=>({raw:t.raw,percent:t.number?.percent}))).map((r,i)=>row(r,i));
  }

  const reject = () => tokens.map((_,i)=>row({
    unknown:words[0],message:"I check",suffix:"only in a sentence with one move",
  },i));
  if (!Array.isArray(clauses) || words.length !== 1 || tokens.length > 2) return reject();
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
  const claim = (right: string) => readClaim({left:verb ? verb[1] : head,right,bare:!!verb},company);
  const at = (r: Reading,i: number, direction?: 1 | -1) => row({...r,approximate:!!clauses[i].marker},i,direction);

  // D1: "rose to X". D2: "rose from Y to X", "rose to X from Y"
  // or "X, up from Y". Only the first form of D2 puts the base first.
  const baseFirst = prep === "from" && join === "to";
  const baseLast = (prep === "to" && join === "from") || (!verb && (join === "up from" || join === "down from"));
  if ((prep === "to" && !join) || baseFirst || baseLast) {
    const level = claim(baseLast ? between : tail);
    if ("unknown" in level || level.baseYear || level.role) return reject();
    const i = baseFirst ? 1 : 0;
    const current = at(level,i);
    const cell = current.cell;
    let base: DraftFigure | undefined;
    if (baseFirst || baseLast) {
      const year = fiscalDate(baseFirst ? between : tail);
      if (!year || !level.year || year >= level.year || level.ratio?.endsWith("_growth")) return reject();
      base = at({...level,year,end:undefined},1-i);
      if (!cell || !base.cell) return reject();
    }
    if (!cell) return !level.year && hasYear ? [current] : reject();
    const prior = base?.cell ?? resolve(company,{metric:level.metric,ratio:level.ratio,year:cell.fiscalYear-1},derived);
    if (!prior) return [row({unknown:"FY"+(cell.fiscalYear-1),message:"No prior filing for"},i)];
    const loss = level.sign === -1;
    const change = (cell.value-prior.value)*(loss ? -1 : 1);
    const result = Math.sign(change) === sign ? current
      : wrongDirection(current,prior,loss,change,notice(level.year,cell.fiscalYear,!!clauses[i].marker,current.raw));
    return !base ? [result] : baseFirst ? [base,result] : [result,base];
  }

  // G1/G2: "grew R [to X]" or "X, up R". Only R may name a base.
  const rateFirst = verb && (!prep || prep === "by") && (!join || join === "to");
  const rateLast = !verb && !!gap?.[3];
  if (!rateFirst && !rateLast) return reject();
  const i = rateLast ? 1 : 0;
  const rateTail = rateFirst && join ? between : tail;
  const period = rateTail.match(growthPeriod);
  const afterRate = rateTail.slice(0,period?.index);
  const afterLevel = rateLast ? between : join ? tail : "";
  if (afterRate && afterLevel) return reject();
  const level = claim(afterRate || afterLevel);
  if ("unknown" in level || level.ratio || level.sign || (period?.[1] && level.year !== Number(period[1])+1)) return reject();
  if (!tokens[i].number?.percent || (join && tokens[1-i].number?.percent !== false)) return reject();
  const rate = at({...level,ratio:level.metric+"_growth"},i,sign);
  if (!rate.cell) return !level.year && hasYear ? tokens.map((_,n)=>row(level,n)) : reject();
  if (!join) return [rate];
  const amount = at(level,1-i);
  if (!amount.cell) return reject();
  return rateLast ? [amount,rate] : [rate,amount];
}

// Break at sentences, list items, headings and paragraphs. Keep soft wraps in
// amounts and units. A later sentence cannot supply a missing fiscal year.
export function checkDraft(text: string, company: Company): DraftReport {
  const figures: DraftFigure[] = [];
  // A date elsewhere disables the default. It never supplies a date here.
  const hasYear = /\b(?:(?:fy\s*|fiscal\s+(?:year\s+)?)(?:19|20)\d\d|year ended\s+(?:[a-z]+\s+\d{1,2},?\s+)?\d{4})\b/i.test(text);
  let derived: Derived[] | undefined;
  const breaks = /(?<=:|\bfy\d{4})[ \t]*[\r\n]+|(?<!\bapprox|\bvs|\binc|\bcorp|\bltd|\bs\.a|\bco)[.!?](?=\s|$)|(?:\r?\n){2,}|[\r\n\u2028\u2029]+(?=\s*(?:[-*•]\s|#+ |\[\^?\d+\]:|fy\s*\d{4}\s+\w|[^\n\r]{1,80}:[ \t]*[\r\n]))|$/gi;
  let start = 0;
  for (const boundary of text.matchAll(breaks)) {
    const block = text.slice(start,boundary.index);
    const heading = block.match(/^\s*#+ [^\n\r]+[\r\n]+/)?.[0] ?? "";
    const sentence = block.slice(heading.length);
    const {tokens,parts} = tokenize(sentence,start + heading.length);
    start = boundary.index + boundary[0].length;
    if (!tokens.length) continue;
    if (tokens.some(t => t.number?.percent)) derived ??= derivedValues(company);
    figures.push(...checkSentence(parts,tokens,sentence.trim(),company,derived ?? [],hasYear));
  }
  const summary = {figures:figures.length,same:0,different:0,no_cell:0};
  for (const f of figures) summary[f.status]++;
  return {figures,summary};
}
