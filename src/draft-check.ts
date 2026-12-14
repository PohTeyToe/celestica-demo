// The live editor compares printed figures, not prose. Choose a measure and
// year before looking at the value. The recorded scorer in check.ts is separate.
import { CITATION, extractNumbers, matchesAtPrecision, type Parsed, type Status } from "./check.ts";
import { fmtMoney, fmtPct } from "./brief.ts";
import { draftWarning } from "./draft-warning.ts";
import { derivedValues, latestYear, METRIC_LABELS, type Company, type Derived, type Fact, type Metric } from "./model.ts";

export type DraftStatus = Status;
export type FilingCell = {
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
  comparison?: "equal" | "different";
  signedAs?: string;
  note: string;
  context: string;
};
export type DraftReport = {
  figures: DraftFigure[];
  warning?: string;
  summary: { figures: number; verified: number; wrong: number; unsupported: number };
};
type Amount = Parsed & { refs: string[] };
type Measure = { metric: Metric; ratio?: string; sign?: 1 | -1 };
type Reading = Measure & { year: number; direction?: 1 | -1; priorLevel?: boolean; end?: string };

const measures: [RegExp, Measure][] = [
  [/\br&d\b/, { metric: "rd_expense" }],
  [/\b(?:capex|capital (?:spending|expenditures?|spend))\b/, { metric: "capex" }],
  [/\bgross margins?\b/, { metric: "gross_profit", ratio: "gross_margin" }],
  [/\boperating margins?\b/, { metric: "operating_income", ratio: "operating_margin" }],
  [/\bnet margins?\b/, { metric: "net_income", ratio: "net_margin" }],
  [/\bgross profit\b/, { metric: "gross_profit" }],
  [/\boperating loss\b/, { metric: "operating_income", sign: -1 }],
  [/\boperating profit\b/, { metric: "operating_income", sign: 1 }],
  [/\boperating income\b/, { metric: "operating_income" }],
  [/\bnet loss\b/, { metric: "net_income", sign: -1 }],
  [/\bnet profit\b/, { metric: "net_income", sign: 1 }],
  [/\bnet (?:income|earnings)\b/, { metric: "net_income" }],
  [/\b(?:revenues?|sales|top line)\b/, { metric: "revenue" }],
  [/\binventor(?:y|ies)\b/, { metric: "inventory" }],
];
const growth = /\b(?:growth|change|rose|grew|increased?|climbed|up|fell|declined?|decreased?|dropped|down)\b/;
const years = (s: string) => [...s.matchAll(/\b(?:fy\s*|fiscal (?:year )?)?((?:19|20)\d\d)\b/g)].map(m => Number(m[1]));

function measure(text: string): Measure | undefined {
  const hits = measures.filter(([re]) => re.test(text)).map(([, m]) => m);
  if (hits.length < 2) return hits[0];
  if (hits.every(m => m.metric === hits[0].metric)) return hits.find(m => m.sign) ?? hits[0];
  if (hits.length === 2 && hits[1].metric === "revenue" &&
      (/\bof (?:sales|revenue)\b/.test(text) || /\brevenue growth\b/.test(text))) return hits[0];
}

// Read only the local cell address. No search by value and no scope propagation
// between sentences. Parallel amounts may share a measure or a fiscal year.
function address(parts: string[], i: number, amount: Amount, prior: Reading | undefined, c: Company, defaultYear: number): Reading | undefined {
  const percent = amount.kind === "percent";
  const left = parts[i].split(/(?:\band\b|\bwhile\b|\bwhereas\b|\bwith\b|\bversus\b|\bagainst\b|;|,\s*(?=(?:a |an )?(?:change|increase|decrease|up|down)\b))/).at(-1)!;
  const right = parts[i+1].split(/,(?! \d{4}\b)|;|\b(?:and|while|whereas|with|versus|vs|compared|from|against|over)\b/)[0];
  const prefix = left.replace(/\bup to\b/g, "");
  const suffix = right.trim();
  const reverse = (/^(?:in|of)\b/.test(suffix) || percent) && measure(suffix);
  const named = measure(prefix);
  const basis: Measure | undefined = named || reverse || (prior && {metric: prior.metric});
  if (!basis) return;
  const {metric} = basis;
  const ratio = basis.ratio;
  const signed = basis.sign;
  const scope = prefix + " " + suffix;
  if (/\bfy(?!\s*(?:19|20)\d\d\b)|\bfiscal\s+['’]\d|(?:19|20)\d\d\s*[\/–-]\s*(?:fy)?\d{2,4}\b/.test(scope.replace(/\d{4}-\d\d-\d\d/g, ""))) return;
  const ending = scope.match(/\byear ended (\d{4}-\d{2}-\d{2}|[a-z]+ \d\d?,? \d{4})/);
  const end = ending?.[1];
  const date = end && (/^\d/.test(end) ? end : new Date(end + " UTC"));
  if (date instanceof Date && !Number.isFinite(date.getTime())) return;
  const iso = date instanceof Date ? date.toISOString().slice(0,10) : date;
  const fiscal = iso ? c.facts.find(f => f.periodEnd === iso)?.fiscalYear : undefined;
  if (iso && !fiscal) return;
  const stated = new Set(years(ending ? scope.replace(ending[0], "") : scope));
  if (fiscal) stated.add(fiscal);
  if (stated.size > 1 || /\bfiscal years\b/.test(scope)) return;
  const explicit = stated.values().next().value;
  // One shared figure after two fiscal years does not identify a single cell.
  if (i === 0 && /\bfy\s*\d{4}\s+(?:and|or)\s+fy\s*\d{4}\b/.test(parts[0])) return;
  const from = /\bfrom\s*$/.test(prefix);
  const previous = (from && (/\bto\s*$/.test(suffix) || !!prior)) || /a year earlier/.test(suffix);
  let year = explicit ?? prior?.year ?? years(parts.join(" "))[0] ?? defaultYear;
  if (previous && !(explicit && prior && prior.year !== explicit)) year--;
  if (!explicit && prior && /\bto\s*$/.test(prefix) && /\bfrom\s*$/.test(parts[i-1])) year = prior.year + 1;
  const reading: Reading = {metric, year, end: iso, ratio, sign: signed, priorLevel: previous};

  if (percent && (/\busd\s*$/.test(prefix) || /^usd\b/.test(suffix) || from)) return;
  const share = /\b(?:share|percentage|of (?:sales|revenue))\b/.test(scope);
  const change = growth.test(prefix) && !/\bup to\b/.test(left);
  if (share && (metric === "rd_expense" || metric === "capex")) {
    reading.ratio = metric === "rd_expense" ? "rd_share" : "capex_share";
  } else if (change && (percent || !/\b(?:to|from)\s*$/.test(prefix))) {
    if (ratio || signed) return;
    reading.ratio = metric + "_growth";
  }
  const rise = /\b(?:rose|grew|increased?|climbed|up)\b/.test(prefix);
  const fall = /\b(?:fell|declined?|decreased?|dropped|down)\b/.test(prefix);
  if (rise && fall) return;
  if (rise || fall) reading.direction = rise ? 1 : -1;
  const loss = /\bloss\b/.test(prefix) || /^loss\b/.test(suffix);
  const profit = /\bprofit\b/.test(prefix) || /^profit\b/.test(suffix);
  const negative = /\b(?:negative|minus)\b/.test(prefix);
  if (loss && profit) return;
  if ((metric === "net_income" || metric === "operating_income") && (loss || profit)) {
    reading.sign = loss ? -1 : 1;
  }
  if (negative && (reading.sign === 1 || reading.direction === 1)) return;
  if (negative) reading.sign = -1;
  if (percent && reading.direction) reading.sign = reading.direction;
  const relative = parts[i+1].match(/^\s*(?:from|vs\.?|versus|compared (?:to|with)) (?:the )?fy\s*(\d{4})\b/);
  if (relative && i === parts.length-2 && Number(relative[1]) !== year-1) return;
  return reading;
}

// A spelled-out figure is visible in the editor but has no numeric value.
// Recognize financial units so ordinary prose ("one more call") isn't a claim.
const wordNumber = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;
const spelled = new RegExp(wordNumber.source + "(?:[\\s-]+(?:" + wordNumber.source +
  "|hundred|and)){0,16}\\s+(?:(?:thousand|million|billion|trillion)(?:\\s+dollars?)?|dollars?|percent)\\b", "gi");

// Collapse whitespace before lexing (including CRLF inside a scaled amount).
// Keep a map back to the exact characters selected in the original draft.
function tokenize(raw: string, offset: number) {
  const positions: number[] = [];
  let text = raw;
  if (/\s\s/.test(raw)) {
    text = raw.replace(/\s+|\S/g, (token, index) => {
      positions.push(index);
      return token.length > 1 ? " " : token;
    });
    positions.push(raw.length);
  }
  const blank = (s: string) => " ".repeat(s.length);
  const masked = text.replace(CITATION, blank);
  // Keep dates for identifying the fiscal year, but skip them as amounts.
  const numeric = masked.replace(/\b\d{4}-\d{2}-\d{2}\b/g, blank)
    .replace(/\bfiscal\s+['’]\d{2}\b/gi, blank)
    .replace(/\b(?:fy\s*)?\d{4}\s*[/–-]\s*\d{2}\b/gi, blank)
    .replace(/\b\d+\s+(?=(?:days?|weeks?|months?|quarters?|years?)\b)/gi, blank)
    .replace(/\busd(?=\b|\d)|[a-z](?=\$)/gi, blank).replace(/[０-９]/g, d => String(d.charCodeAt(0)-0xff10));
  const amounts: Amount[] = extractNumbers(numeric, offset).map(n => {
    let start = n.end - n.raw.length - offset, end = n.end - offset;
    // In "(gross profit -$78.2M)" the prose owns the closing bracket.
    // Keep both brackets in accounting amounts such as "($37.9M)".
    if (n.raw.endsWith(")") && !n.raw.includes("(") && /\([^()]*$/.test(text.slice(0,start))) end--;
    let kind = n.kind;
    if (kind !== "percent") {
      const prefix = text.slice(0, start).match(n.raw.startsWith("$") ? /\b(?:usd\s*|us)$/i : /\busd\s*$/i);
      const suffix = text.slice(end).match(/^\s+(?:usd|dollars?)\b/i);
      if (prefix) start -= prefix[0].length;
      if (suffix) end += suffix[0].length;
      if (prefix || suffix || /(?:thousand|million|billion|trillion|[kmbt])$/i.test(n.raw)) kind = "money";
    }
    return { ...n, kind, raw: text.slice(start, end), start: offset + start, end: offset + end, refs: [] };
  });
  for (const m of masked.matchAll(spelled)) {
    const start = offset + m.index;
    amounts.push({ raw: m[0], start, end: start + m[0].length, refs: [], kind: "number",
      value: NaN, decimals: 0, explicitSign: false });
  }
  amounts.sort((a,b) => a.start - b.start);
  let pattern = "";
  let at = 0;
  for (const [i, n] of amounts.entries()) {
    pattern += masked.slice(at, n.start - offset) + "@";
    at = n.end - offset;
    const following = text.slice(at, (amounts[i+1]?.start ?? offset + text.length) - offset);
    n.refs = [...following.matchAll(CITATION)].flatMap(m => m[0].slice(1,-1).split(";").map(s => s.trim()));
  }
  pattern += masked.slice(at);
  if (text.includes("@") || (amounts.length && text.slice(0, amounts[0].start-offset).match(CITATION))) pattern = "";
  if (positions.length) for (const n of amounts) {
    n.start = offset + positions[n.start - offset];
    n.end = offset + positions[n.end - offset];
    n.raw = raw.slice(n.start - offset, n.end - offset);
  }
  return { amounts, pattern };
}

function cited(ref: string, inputs: Fact[]) {
  const parts = ref.match(/^FY\s?(\d{4}),\s*([^,]+),\s*(\d{10}-\d{2}-\d{6})$/i);
  if (!parts) return false;
  const [, year, tag, accession] = parts;
  return inputs.some(f => f.accession === accession && f.fiscalYear === Number(year) &&
    (tag === f.tag || tag === f.tag.replace(/^us-gaap:/, "") || tag === f.metric.replace("_", " ")));
}

// Keep the precise value and the source cells alongside the display value.
// A percentage always uses the named formula, never the underlying dollars.
function resolve(c: Company, r: Reading, derived: Derived[]): FilingCell | undefined {
  const source = c.facts.find(f => f.metric === r.metric && f.fiscalYear === r.year);
  if (!source || (r.end && source.periodEnd !== r.end)) return;
  const ratio = derived.find(d => d.key === r.ratio && d.fiscalYear === r.year);
  if (r.ratio && !ratio) return;
  const inputs = ratio?.inputs ?? [source];
  const value = ratio?.percent ?? source.value;
  if (!Number.isFinite(value) || inputs.some(f => f.unit !== "USD")) return;
  return {
    label: ratio?.label.replace("change vs prior year","growth") ?? METRIC_LABELS[r.metric],
    fiscalYear: r.year, periodEnd: source.periodEnd, currency: "USD", period: "annual", basis: "as filed",
    unit: ratio ? "percent" : "USD", value, display: ratio ? fmtPct(value) : fmtMoney(value), inputs,
  };
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export function cellName(cell: FilingCell) {
  return "FY" + cell.fiscalYear + " " + cell.label + " (year ended " + dateFormat.format(new Date(cell.periodEnd)) +
    ", USD, annual, as filed)";
}

function compare(n: Amount, reading: Reading | undefined, cell: FilingCell | undefined, context: string): DraftFigure {
  const base: DraftFigure = {
    raw: n.raw, start: n.start, end: n.end, context, metric: reading?.metric, fiscalYear: reading?.year,
    status: "unsupported", note: "No clear annual cell for this figure.",
  };
  if (!Number.isFinite(n.value)) return {...base, note: "Write the amount in digits."};
  if (!reading || !cell) return base;
  const { sign, ratio } = reading;
  const badUnit = n.kind !== (ratio ? "percent" : "money") ||
    (ratio && !/^[-+−]?\s*[\d,.]+\s*(?:%|percent)$/i.test(n.raw)) ||
    (n.kind === "money" && /[()]/.test(n.raw) && !/^(?:\(\$[^()]+\)|\$\([^()]+\)(?:[KMBT])?)$/i.test(n.raw));
  if (badUnit) return {...base, note: "No comparable cell in this unit."};
  if ((n.explicitSign && sign && sign !== Math.sign(n.value)) || (!n.value && (n.explicitSign || sign))) {
    return {...base, note: "Check the written sign."};
  }
  base.cell = cell;
  const value = sign ? sign * Math.abs(n.value) : n.value;
  if (value !== n.value) base.signedAs = ratio ? fmtPct(value) : fmtMoney(value);
  const equal = matchesAtPrecision(value, cell.value, n.decimals, true);
  base.comparison = equal ? "equal" : "different";
  if (!n.refs.every(ref => cited(ref, cell.inputs))) return {...base, note: "Check the citation."};
  if (value === 0 && cell.value !== 0) return {...base, note: "The filing value is nonzero."};
  return {...base, status: equal ? "verified" : "wrong", note: equal ? "Equals" : "Does not equal"};
}

// Split at sentence or list boundaries, keeping wraps inside the same value.
// A document warning is applied once, independently of these boundaries.
export function checkDraft(text: string, c: Company): DraftReport {
  let warning = draftWarning(text,c);
  const fiscalYears = new Set(years(text.replace(CITATION,"").toLowerCase()));
  const defaultYear = fiscalYears.size === 1 ? [...fiscalYears][0] : latestYear(c);
  if (!warning && fiscalYears.size > 1) {
    warning = text.match(/(?:^|[.!?]\s+)\s*(FY\s*\d{4})[.!?](?:\s|$)/i)?.[1];
  }
  const figures: DraftFigure[] = [];
  let derived: Derived[] | undefined;
  const breaks = /(?<=[.!?])\s+|[\r\n\u2028\u2029]+\s*(?=[-*•#]\s|fy\s*\d{4}\s+\w)|$/gi;
  let start = 0;
  for (const boundary of text.matchAll(breaks)) {
    const sentence = text.slice(start, boundary.index);
    const {amounts, pattern} = tokenize(sentence, start);
    start = boundary.index + boundary[0].length;
    if (!amounts.length) continue;
    const parts = pattern.toLowerCase().replace(/\s+/g," ").replace(/\b(?:research and development|r and d)\b/g,"r&d").split("@");
    const context = sentence.trim();
    let prior: Reading | undefined;
    for (const [i, amount] of amounts.entries()) {
      const reading = parts.length === amounts.length+1 ? address(parts, i, amount, prior, c, defaultYear) : undefined;
      if (reading?.ratio) derived ??= derivedValues(c);
      const cell = reading && resolve(c, reading, derived ?? []);
      // A level can equal the cell even when a verb says the opposite.
      // Flag that wording without turning a numerical equality into a miss.
      if (!warning && reading?.direction && !reading.ratio) {
        const at = (year: number) => c.facts.find(f => f.metric === reading.metric && f.fiscalYear === year)?.value;
        const year = reading.year + (reading.priorLevel ? 1 : 0);
        const current = at(year), previous = at(year - 1);
        if (current === undefined || previous === undefined || Math.sign(current - previous) !== reading.direction) {
          warning = context.slice(0,160);
        }
      }
      figures.push(compare(amount, reading, cell, context));
      prior = reading;
    }
  }
  if (warning) for (const figure of figures) {
    if (figure.status !== "unsupported") figure.note = "Review the quoted wording.";
    figure.status = "unsupported";
  }
  const count = (status: DraftStatus) => figures.filter(f => f.status === status).length;
  return { warning, figures, summary: { figures: figures.length, verified: count("verified"), wrong: count("wrong"), unsupported: count("unsupported") } };
}

export const MAX_DRAFT = 25_000;

export function comparisonText(f: DraftFigure) {
  if (!f.cell || !f.comparison) return f.note;
  const relation = f.comparison === "equal" ? "Equals" : "Does not equal";
  const sign = f.signedAs ? "Read as " + f.signedAs + ". " : "";
  return sign + relation + " " + cellName(f.cell) + " · " + f.cell.display;
}

export function warningText(quote: string) {
  const stop = /[.!?]$/.test(quote) ? "" : ".";
  return "Your text also says “" + quote + "”" + stop + " I compared with USD annual cells and did not apply that.";
}
