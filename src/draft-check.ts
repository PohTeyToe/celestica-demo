// The live checker accepts a small grammar of annual filing claims. Only a complete
// parse can reach the comparison step. The recorded December scorer is separate.
import { CITATION, describeDerived, describeFact, extractNumbers, matchesAtPrecision, type Parsed } from "./check.ts";
import { derivedValues, latestYear, type Company, type Derived, type Fact, type Metric } from "./model.ts";

export type DraftStatus = "verified" | "wrong" | "unsupported";
export type DraftFigure = {
  raw: string;
  start: number;
  end: number;
  status: DraftStatus;
  metric?: Metric;
  fiscalYear?: number;
  matched?: string; // the cell or ratio it matched
  expected?: string; // what the filing says, for wrong figures
  note: string;
  context: string;
};
export type DraftReport = { figures: DraftFigure[]; summary: { figures: number; verified: number; wrong: number; unsupported: number } };

type Sign = 1 | -1;
type Op = ">" | ">=" | "<" | "<=";
type Measure = { metric: Metric; ratio?: string; sign?: Sign };
type Reading = Measure & {
  year?: number;
  previous?: boolean;
  direction?: Sign;
  op?: Op;
  magnitude?: boolean;
  currency?: "USD";
  qualifier?: { metric: Metric; direction: Sign };
};
type Amount = Parsed & { refs: string[] };
type Claim = Reading & { company: Company; year: number; amount: Amount; value: number };

const measures: [RegExp, Measure][] = [
  [/^gross margin\b/, { metric: "gross_profit", ratio: "gross_margin" }],
  [/^operating margin\b/, { metric: "operating_income", ratio: "operating_margin" }],
  [/^net margin\b/, { metric: "net_income", ratio: "net_margin" }],
  [/^gross profit\b/, { metric: "gross_profit" }],
  [/^operating income\b/, { metric: "operating_income" }],
  [/^operating loss\b/, { metric: "operating_income", sign: -1 }],
  [/^operating profit\b/, { metric: "operating_income", sign: 1 }],
  [/^net (?:income|earnings)\b/, { metric: "net_income" }],
  [/^net loss\b/, { metric: "net_income", sign: -1 }],
  [/^net profit\b/, { metric: "net_income", sign: 1 }],
  [/^r&d(?: expense| spending)?\b/, { metric: "rd_expense" }],
  [/^(?:capex|capital (?:spending|expenditures?|spend))\b/, { metric: "capex" }],
  [/^(?:revenue|sales|top line)\b/, { metric: "revenue" }],
  [/^inventory\b/, { metric: "inventory" }],
];

const operators: Record<string, Op> = {
  "at least": ">=", "no less than": ">=", "not below": ">=", "not under": ">=",
  "at most": "<=", "no more than": "<=", "not above": "<=", "not over": "<=",
  "under": "<", "below": "<", "less than": "<", "above": ">", "over": ">", "more than": ">",
};
const period = /^(?:(?:in|for|at the end of) )?(?:fy ?|fiscal (?:year )?)?((?:19|20)\d\d)\b/;
const yearEnd = / (?:in |for )?(?:fy ?|fiscal (?:year )?)?((?:19|20)\d\d)(?=$|, (?:up|down) from @$)/;
const share = /^(?:as (?:a )?(?:share|percentage) )?of (?:revenue|sales)\b/;
const upward = /^(?:rose|grew|increased|climbed|up)\b/;
const downward = /^(?:fell|declined|decreased|dropped|down)\b/;
const exactMeasure = (text: string) => measures.find(([re]) => text.match(re)?.[0] === text)?.[1];

// An issuer token can only come from an exact name or ticker of the selected filer.
function companyName(c: Company) {
  const names = [c.legalName, c.name, c.ticker].filter(Boolean)
    .sort((a,b) => b.length - a.length).map(s => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"));
  return new RegExp("\\b(?:" + names.join("|") + ")(?:['’]s|['’])?(?=\\s|$)", "gi");
}

// Consume from the left. Every word, unit and amount (@) must fit the same
// construction. Unknown modifiers never disappear in a search for a metric.
function parseClause(input: string, prior?: Reading): Reading[] | undefined {
  let rest = input;
  function take(pattern: RegExp) {
    const match = rest.match(pattern);
    if (match) rest = rest.slice(match[0].length).trimStart();
    return match;
  }

  const issuer = take(/^~company\b/);
  const prefix = take(period);
  if (!issuer) take(/^~company\b/);
  const relative = rest.match(/ (?:from|vs\.?|versus|compared (?:with|to)) (?:the )?(?:fy ?|fiscal (?:year )?)?((?:19|20)\d\d)(?: level)?$/);
  if (relative) rest = rest.slice(0, relative.index);
  const suffix = rest.match(yearEnd);
  if (suffix) rest = rest.replace(yearEnd, "");
  const extra = rest.match(/ despite (higher|lower) (.+)$/);
  let qualifier: Reading["qualifier"];
  if (extra) {
    const measure = exactMeasure(extra[2]);
    if (!measure || measure.ratio || measure.sign) return;
    qualifier = { metric: measure.metric, direction: extra[1] === "higher" ? 1 : -1 };
    rest = rest.slice(0, extra.index);
  }
  take(/^(?:booked|reported)\b/);
  const named = measures.find(([re]) => re.test(rest));
  if (named) take(named[0]);
  const middle = take(period);
  const years = [prefix, middle, suffix].filter(Boolean);
  if (years.length > 1) return;
  const year = years.length ? Number(years[0]![1]) : undefined;

  // Only parallel periods and an attached change may omit a measure.
  let basis = named?.[1];
  if (!basis) {
    const reverse = rest.match(/^@ (?:in|of) (.+)$/);
    if (reverse) {
      basis = exactMeasure(reverse[1]);
      rest = "@";
    } else if (prior && (year || /^(?:a change of|growth|change)\b/.test(rest))) {
      basis = { metric: prior.metric, ratio: prior.ratio, sign: prior.sign };
    }
  }
  if (!basis) return;
  const reading: Reading = { ...basis, year, qualifier };
  const shareBefore = take(share);
  const growth = take(/^(?:growth|(?:a )?change)\b/);
  if (!reading.year) {
    const when = take(period);
    if (when) reading.year = Number(when[1]);
  }
  take(/^(?:was|were|is|of|came to|stood at|ran at|reached|totaled|totalled|amounted to)\b|^:/);
  const direction = take(upward) ? 1 : take(downward) ? -1 : undefined;
  if (relative && (!(growth || direction) || Number(relative[1]) !== (reading.year ?? 0) - 1)) return;
  if (direction) {
    if (basis.ratio || growth || shareBefore || reading.sign) return;
    const level: Reading = { ...reading, direction };
    if (rest === "to @") return [level];
    if (rest === "from @ to @") return [{ ...level, previous: true }, level];
    if (rest === "@ from @ to @") {
      return [{ ...level, ratio: basis.metric + "_growth" }, { ...level, previous: true }, level];
    }
    take(/^by\b/);
  }
  const signText = take(/^(?:a )?(?:profit|loss) of\b/);
  const op = Object.keys(operators).find(word => rest.startsWith(word + " "));
  if (op) {
    reading.op = operators[op];
    rest = rest.slice(op.length + 1);
  }
  take(/^(?:about|roughly|approximately)\b|^~/);
  const negative = take(/^(?:negative|minus)\b/);
  const usd = take(/^usd\b/);
  if (!take(/^@/)) return;
  if (usd || take(/^usd\b/)) reading.currency = "USD";
  const signAfter = take(/^(?:profit|loss)\b/);
  if (signText || signAfter) {
    if (basis.ratio || direction || growth || !["net_income","operating_income"].includes(basis.metric)) return;
    for (const word of [signText,signAfter]) {
      if (!word) continue;
      const sign = word[0].includes("loss") ? -1 : 1;
      if (reading.sign && reading.sign !== sign) return;
      reading.sign = sign;
    }
    take(reading.sign === 1 ? /^, not a loss$/ : /^, not a profit$/);
  }
  reading.magnitude = !negative && Boolean(reading.sign || direction);
  if (negative) {
    if (reading.sign === 1 || direction === 1) return;
    reading.sign = -1;
  }
  if (shareBefore || take(share)) {
    if (growth || direction) return;
    if (basis.metric === "rd_expense") reading.ratio = "rd_share";
    else if (basis.metric === "capex") reading.ratio = "capex_share";
    else return;
  } else if (growth || direction) {
    if (basis.ratio || basis.sign) return;
    reading.ratio = basis.metric + "_growth";
    reading.direction = direction;
    take(/^on the year$/);
  }
  if (!reading.ratio && !reading.sign && !reading.op && /^(?:, )?(?:up|down) from @$/.test(rest)) {
    reading.direction = rest.includes("up") ? 1 : -1;
    return [reading, { ...reading, previous: true }];
  }
  if (rest) return;
  return [reading];
}

// Preserve offsets in the original editor text. Citations never supply years
// or numbers to the claim itself, and must later identify that claim's inputs.
function tokenize(text: string, offset: number) {
  const masked = text.replace(CITATION, s => " ".repeat(s.length));
  // Preserve qualifiers in the grammar while isolating the numeric spans.
  // A prefix like CAD$ still has a dollar amount; /26 in FY2025/26 isn't one.
  const numeric = masked.replace(/[a-z](?=\$)/gi, " ")
    .replace(/\b(?:fy\s*)?\d{4}\s*[/–-]\s*\d{2}\b/gi, s => " ".repeat(s.length));
  const amounts: Amount[] = extractNumbers(numeric, offset).map(n => ({
    ...n, start: n.end - n.raw.length, refs: [],
  }));
  let pattern = "";
  let at = 0;
  for (const [i, n] of amounts.entries()) {
    pattern += masked.slice(at, n.start - offset) + "@";
    at = n.end - offset;
    const following = text.slice(at, (amounts[i+1]?.start ?? offset + text.length) - offset);
    n.refs = [...following.matchAll(CITATION)].flatMap(m => m[0].slice(1,-1).split(";").map(s => s.trim()));
  }
  pattern += masked.slice(at);
  if (/[@]|~company/i.test(text) || (amounts.length && text.slice(0, amounts[0].start-offset).match(CITATION))) pattern = "";
  return { amounts, pattern };
}

function parseSentence(pattern: string, company: Company, issuer: RegExp): Reading[][] {
  const text = pattern.trim().replace(/^[-*•]\s+/, "").replace(/\.$/, "").trimEnd()
    .replace(issuer, "~company").toLowerCase().replace(/\s+/g, " ")
    .replace(/\b(?:research and development|r and d)\b/g, "r&d")
    .replace(/^((?:(?:in|for) )?(?:fy ?|fiscal (?:year )?)?\d{4}), /, "$1 ");
  const clauses = text.split(/, (?!up from |down from |not a )(?:and |while |but )?|; *| (?:and|while|but|whereas|with|versus|vs\.?) (?!the |fy ?\d{4}$)/);
  const groups: Reading[][] = [];
  for (const clause of clauses) {
    const group = parseClause(clause, groups.at(-1)?.at(-1));
    if (!group) return [];
    groups.push(group);
  }
  const readings = groups.flat();
  const years = new Set(readings.map(r => r.year).filter(y => y !== undefined));
  if (years.size > 1 && readings.some(r => !r.year)) return [];
  const fallback = years.values().next().value ?? latestYear(company);
  for (const r of readings) r.year = (r.year ?? fallback) - (r.previous ? 1 : 0);
  return groups;
}

function bind(company: Company, r: Reading, n: Amount): Claim | undefined {
  if (!r.year || !Number.isFinite(n.value)) return;
  if (n.kind !== (r.ratio ? "percent" : "money") || (r.currency && r.ratio)) return;
  // Reject mixed units, incomplete parentheses and ambiguous double signs.
  if (r.ratio && !/^[-+−]?\s*[\d,.]+\s*(?:%|percent)$/i.test(n.raw)) return;
  if (n.kind === "money" && /[()]/.test(n.raw) && !/^(?:\(\$[^()]+\)|\$\([^()]+\)(?:[KMBT])?)$/i.test(n.raw)) return;
  const sign = r.sign ?? (r.ratio ? r.direction : undefined);
  if (n.explicitSign && sign && sign !== Math.sign(n.value)) return;
  if (n.value === 0 && (n.explicitSign || sign)) return;
  const value = sign ? sign * Math.abs(n.value) : n.value;
  return { ...r, company, amount: n, year: r.year, value, currency: r.ratio ? undefined : "USD" };
}

function cited(ref: string, inputs: Fact[]) {
  const parts = ref.match(/^FY\s?(\d{4}),\s*([^,]+),\s*(\d{10}-\d{2}-\d{6})$/i);
  if (!parts) return false;
  const [, year, tag, accession] = parts;
  return inputs.some(f => f.accession === accession && f.fiscalYear === Number(year) &&
    (tag === f.tag || tag === f.tag.replace(/^us-gaap:/, "") || tag === f.metric.replace("_", " ")));
}

function compare(actual: number, op: Op, bound: number) {
  if (op === ">") return actual > bound;
  if (op === ">=") return actual >= bound;
  if (op === "<") return actual < bound;
  return actual <= bound;
}

function check(claim: Claim, ratios: Derived[], base: DraftFigure): DraftFigure {
  const { company, year, amount, metric, ratio, direction, qualifier, value, op } = claim;
  const unknown = (note: string) => ({ ...base, note });
  const cell = (m: Metric, y: number) => company.facts.find(f => f.metric === m && f.fiscalYear === y && f.unit === "USD");
  const source = cell(metric, year);
  if (!source) return unknown("No annual USD figure for this measure and year.");
  let actual = source.value;
  let inputs = [source];
  let label = describeFact(source);
  if (ratio) {
    const d = ratios.find(x => x.key === ratio && x.fiscalYear === year);
    if (!d || !d.inputs.every(f => f.unit === "USD")) return unknown("Missing figures for this percentage.");
    if (ratio.endsWith("_growth") && d.inputs.some(f => f.value < 0)) return unknown("Change across a loss is ambiguous.");
    actual = d.percent;
    inputs = d.inputs;
    label = describeDerived(d);
  }
  if (!amount.refs.every(ref => cited(ref, inputs))) return unknown("Citation doesn't identify the source figures.");
  if (!op && value === 0 && actual !== 0) return unknown("A nonzero filing value cannot be reported as zero.");

  // Direction modifies the entire comparison, including both endpoints of a
  // from/to pair. Never pass an endpoint merely because its dollar value fits.
  const checks = [];
  if (direction) checks.push({metric, direction});
  if (qualifier) checks.push(qualifier);
  const endYear = year + (claim.previous ? 1 : 0);
  for (const test of checks) {
    const now = cell(test.metric,endYear), then = cell(test.metric,endYear-1);
    if (!now || !then) return unknown("Both years are required to check direction.");
    if (Math.sign(now.value - then.value) !== test.direction) {
      const trend = now.value > then.value ? "rose" : now.value < then.value ? "fell" : "was unchanged";
      return { ...base, status: "wrong", expected: test.metric.replace("_"," ") + " " + trend, note: "Direction disagrees with the filings." };
    }
  }
  const magnitude = claim.magnitude && !amount.explicitSign;
  const matches = !op ? matchesAtPrecision(value, actual, amount.decimals, true)
    : magnitude ? Math.sign(actual) === Math.sign(value) && compare(Math.abs(actual),op,Math.abs(value))
    : compare(actual,op,value);
  return matches ? { ...base, status: "verified", matched: label, note: "Matches filing." }
    : { ...base, status: "wrong", expected: label, note: "Disagrees with filing." };
}

export function checkDraft(text: string, c: Company): DraftReport {
  const figures: DraftFigure[] = [];
  const ratios = derivedValues(c);
  const issuer = companyName(c);
  // Keep corporate abbreviations attached so "Another Co. FY..." cannot
  // lose the issuer. Lines and complete sentences have independent scopes.
  const breaks = /\n|(?<=[.!?])(?<!\b(?:Inc|Corp|Ltd|Co|Plc|[A-Z](?:\.[A-Z])+)\.)[ \t]+|$/gi;
  let start = 0;
  for (const boundary of text.matchAll(breaks)) {
    const sentence = text.slice(start, boundary.index);
    const { amounts, pattern } = tokenize(sentence, start);
    start = boundary.index + boundary[0].length;
    if (!amounts.length) continue;
    const groups = parseSentence(pattern, c, issuer);
    let i = 0;
    function evaluate(reading?: Reading): DraftFigure {
      const amount = amounts[i++];
      const { raw, start, end } = amount;
      const claim = reading && bind(c, reading, amount);
      const base: DraftFigure = {
        raw, start, end, context: sentence.trim(), metric: reading?.metric, fiscalYear: reading?.year,
        status: "unsupported", note: reading ? "Check the unit, sign or wording." : "Couldn’t verify the whole claim.",
      };
      return claim ? check(claim, ratios, base) : base;
    }
    if (groups.reduce((n, group) => n + group.length, 0) !== amounts.length) {
      figures.push(...amounts.map(() => evaluate()));
      continue;
    }
    for (const group of groups) {
      // A from/to comparison is one claim. A separate clause stands on its own.
      const checked = group.map(evaluate);
      const complete = checked.every(f => f.status === "verified");
      for (const f of checked) {
        if (!complete && f.status === "verified") {
          delete f.matched;
          f.status = "unsupported";
          f.note = "Another figure in this comparison could not be confirmed.";
        }
        figures.push(f);
      }
    }
  }
  const count = (status: DraftStatus) => figures.filter(f => f.status === status).length;
  return { figures, summary: { figures: figures.length, verified: count("verified"), wrong: count("wrong"), unsupported: count("unsupported") } };
}
