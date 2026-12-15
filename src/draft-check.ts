import { CITATION, matchesAtPrecision } from "./check.ts";
import { fmtMoney, fmtPct } from "./brief.ts";
import { addresses, type Parse, type Reading } from "./draft-grammar.ts";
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
    const display = printed.value === value && places > printed.places ? exact() : cell.display;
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

function compare(token: Token, context: string, reading: Parse, company: Company, derived: Derived[], paired?: FilingCell): DraftFigure {
  const {raw,start,end,refs} = token;
  const base = {raw,start,end,context};
  function none(words: string, message = "I don't read", suffix = ""): DraftFigure {
    return {...base,status:"no_cell",description:'No cell. '+message+' "'+(words.trim() || raw)+'"'+(suffix ? " "+suffix : "")+"."};
  }
  if ("unknown" in reading) return none(reading.unknown,reading.message,reading.suffix);
  const {metric,sign,ratio,approximate} = reading;
  const year = reading.year ?? latestYear(company);
  let note = reading.year ? "" : "No year in the draft. Compared with the latest filed year, FY"+year+". ";
  if (approximate) note += "About "+raw+". ";
  const {number} = token;
  if (!number || number.percent !== !!ratio) return none(raw,"No matching unit for");
  if (number.signed && sign && number.value !== 0 && Math.sign(number.value) !== sign) return none(raw,"Conflicting signs for");
  const cell = resolve(company,{...reading,year},derived);
  if (!cell) return none(reading.end ?? "FY"+year+" "+METRIC_LABELS[metric],"No filing data for");
  const missing = refs.find(ref => !cited(ref,cell.inputs));
  if (missing !== undefined) return none(missing,"No matching source for");
  const {places,percent} = number;
  const value = sign ? sign*Math.abs(number.value) : number.value;
  let directionNote = "";
  if (reading.direction && (reading.pair === undefined || paired)) {
    const growth = ratio?.endsWith("_growth") && sign !== undefined;
    const prior = paired ?? (growth ? undefined : resolve(company,{metric,ratio,year:year-1},derived));
    if (!growth && !prior) return none("FY"+(year-1),"No prior filing for");
    // Falling losses mean rising income. A growth cell already carries
    // the change from the prior year, whereas a level needs two readings.
    const change = prior ? (cell.value-prior.value)*(sign ?? 1) : cell.value;
    if (Math.sign(change) !== reading.direction) {
      const trend = change > 0 ? "up" : change < 0 ? "down" : "unchanged";
      directionNote = " ("+trend+" from "+(prior ? prior.display+" in " : "")+"FY"+(year-1)+")";
    }
  }
  const same = !directionNote && matchesAtPrecision(value,cell.value,places,true);
  return {...base,metric,fiscalYear:year,cell,status:same ? "same" : "different",
    description:note+verdict(cell,value,places,same,approximate)+directionNote+" · "+cellName(cell)};
}

// Break at sentences, list items, headings and paragraphs. Keep soft wraps in
// amounts and units. A later sentence cannot supply a missing fiscal year.
export function checkDraft(text: string, company: Company): DraftReport {
  const figures: DraftFigure[] = [];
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
    const readings = addresses(parts,company,tokens.map(t => ({raw:t.raw,percent:t.number?.percent})));
    const context = sentence.trim();
    if (tokens.some(t => t.number?.percent)) derived ??= derivedValues(company);
    const row = (i: number, paired?: FilingCell) => compare(tokens[i],context,readings[i],company,derived ?? [],paired);
    for (const [i,r] of readings.entries()) {
      // A dated partner can still fail its unit, sign, citation or filing check.
      const prior = "pair" in r && r.pair !== undefined ? row(r.pair).cell : undefined;
      figures.push(row(i,prior));
    }
  }
  const summary = {figures:figures.length,same:0,different:0,no_cell:0};
  for (const f of figures) summary[f.status]++;
  return {figures,summary};
}
