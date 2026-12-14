// Checks a free-text draft (an email, a brief, an agent's answer) against one company's 10-K cells.
//
// The rule: a number turns green or red only when its sentence has a shape this checker fully
// understands. Everything else is "unsupported" (grey), never a pass. Supported shapes:
//   a dollar level      "Revenue was $12.39B in FY2025", "net loss of $19.6M", "up from $9.65B"
//   a margin or share   "Gross margin was 12.1%", "R&D ran at 1.0% of revenue"
//   a year-on-year %    "Revenue grew 28.5%", "a change of +28.5% on the year"
// each optionally with a comparison ("more than", "at least", "no less than", "under").
// Grey on purpose: dollar changes ("an increase of $2.7B"), margin changes (points or percent?), %
// changes in a loss, a base year other than the year before, quarters and part-years, numbers with
// no currency, ranges and amounts shared by several metrics ("between", "both", "respectively"),
// negated claims, up and down words at once, and a citation that doesn't resolve to that number's
// own cells.
//
// Binding: each sentence is cut into clauses at commas, semicolons and joining words. A number reads
// its metric, year and direction from its own clause: the metric nearest before it ("$12.39B in
// inventory" names it after), the year right after it, else elsewhere in its clause, else the
// sentence, else the latest year. "From $X" or "vs $X" means the year before.
import { CITATION, describeDerived, describeFact, extractNumbers, matchesAtPrecision, METRIC_WORDS, parseCitation, sentences } from "./check.ts";
import { derivedValues, type Company, type Fact, type Metric } from "./model.ts";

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

const YEAR = /(?<![\d$.,-])(?:FY\s?|fiscal (?:year )?)?((?:19|20)\d{2})(?![\d%-])/gi;
const DOWN = /\b(fell|fall(s|ing)?|declin\w*|decreas\w*|dropp?\w*|down|lower|shrank|shrunk|contract(ed|ion)|slipp?\w*|slid|dipp?\w*|plung\w*)\b/i;
const UP = /\b(rose|rise[sn]?|grew|grow(s|th)?|increas\w*|up|higher|gain(ed|s)?|expand\w*|climb\w*|jump\w*|surg\w*|soar\w*)\b/i;
const CHANGE = new RegExp(`${DOWN.source}|${UP.source}|\\b(change[ds]?|y\\/y|yoy|year[- ]over[- ]year|on the year)\\b`, "i");
const SHARE = /\b(of (revenue|sales)|share|intensity)\b|% of/i;
const PERIOD = /\b(Q[1-4]|quarter(ly|s)?|half[- ]year|H[12]|(first|second) half|month(ly|s)?|year[- ]to[- ]date|YTD|TTM|trailing|run[- ]rate)\b/i;
const BOUNDARY = /;|,(?!\d)|\s(?:and|while|but|whereas|vs\.?|versus|compared (?:with|to))\s/gi;
const PRIOR = /\b(from|compared (?:with|to)|vs\.?|versus)\s*$/i;
const BASE_YEAR = /\b(from|compared (?:with|to)|vs\.?|versus|since|over|relative to)\s+(?:the\s+|a\s+)?$/i;
const GREY_SENTENCE = /\b(between|both|each|respectively|combined|together)\b/i; // ranges and shared amounts
const LEVEL_LEAD = /\b(to|from|at)\s*$/i; // "rose to $12.39B" names a level, not a change
const NEGATIVE_WORD = /\b(negative|minus)\s*$/i;
const MARGIN_KEY: Partial<Record<Metric, string>> = { gross_profit: "gross_margin", operating_income: "operating_margin", net_income: "net_margin" };
const SHARE_KEY: Partial<Record<Metric, string>> = { rd_expense: "rd_share", capex: "capex_share" };
const INCOME: Metric[] = ["gross_profit", "operating_income", "net_income"];

type Hit = { metric: Metric; at: number; end: number; text: string };
type Span = { start: number; end: number };
type Op = ">" | ">=" | "<" | "<=";

function metricHits(text: string): Hit[] {
  return METRIC_WORDS.flatMap(([metric, re]) =>
    [...text.matchAll(new RegExp(re.source, "gi"))].map((m) => ({ metric, at: m.index!, end: m.index! + m[0].length, text: m[0].toLowerCase() })),
  ).sort((a, b) => a.at - b.at);
}

// Clause spans of one sentence. A boundary inside a metric phrase ("research and development") is skipped.
function clausesOf(text: string, hits: Hit[]): Span[] {
  const cuts = [...text.matchAll(BOUNDARY)].map((m) => m.index!).filter((i) => !hits.some((h) => i > h.at && i < h.end));
  return [0, ...cuts].map((start, i) => ({ start, end: cuts[i] ?? text.length }));
}

function comparatorOf(before: string): Op | undefined {
  if (/\b(no|not)\s+(less|fewer)\s+than\s*$/i.test(before) || /\bnot\s+(under|below)\s*$/i.test(before) || /\bat least\s*$/i.test(before)) return ">=";
  if (/\b(no|not)\s+(more|greater)\s+than\s*$/i.test(before) || /\bnot\s+(over|above|exceed\w*)\s*$/i.test(before) || /\b(at most|up to)\s*$/i.test(before)) return "<=";
  if (/\b(under|below|less than|fewer than)\s*$/i.test(before)) return "<";
  if (/\b(more than|greater than|over|above|exceed\w*)\s*$/i.test(before)) return ">";
  return undefined;
}
const holds = (a: number, op: Op, b: number) => (op === ">" ? a > b : op === ">=" ? a >= b : op === "<" ? a < b : a <= b);

export function checkDraft(text: string, c: Company): DraftReport {
  const latest = Math.max(...c.facts.map((f) => f.fiscalYear));
  const derived = derivedValues(c);
  // Blank out citations so their digits aren't read as figures; keep them to test against later.
  const cites = [...text.matchAll(CITATION)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, raw: m[0] }));
  const masked = cites.reduce((t, ci) => t.slice(0, ci.start) + " ".repeat(ci.end - ci.start) + t.slice(ci.end), text);

  const figures: DraftFigure[] = [];
  for (const s of sentences(masked)) {
    const t = s.text;
    const nums = extractNumbers(t, s.start).map((n) => ({ ...n, at: n.start - s.start, to: n.end - s.start }));
    const hits = metricHits(t);
    const years = [...t.matchAll(YEAR)].map((m) => ({ at: m.index!, fy: Number(m[1]), base: BASE_YEAR.test(t.slice(Math.max(0, m.index! - 30), m.index!)) }));
    const baseYear = years.find((y) => y.base)?.fy;
    const clauses = clausesOf(t, hits);
    const clauseOf = (i: number) => clauses.findIndex((cl) => i >= cl.start && i < cl.end);
    const context = t.replace(/\s+/g, " ").trim();
    const partYear = PERIOD.test(t);
    const greySentence = GREY_SENTENCE.test(t);

    nums.forEach((n, i) => {
      const ci = clauseOf(n.at);
      const cl = clauses[ci];
      const inClause = (x: { at: number }) => x.at >= cl.start && x.at < cl.end;
      const prevInClause = i > 0 && clauseOf(nums[i - 1].at) === ci ? nums[i - 1] : undefined;
      const nextInClause = i < nums.length - 1 && clauseOf(nums[i + 1].at) === ci ? nums[i + 1] : undefined;
      const before = t.slice(prevInClause ? prevInClause.to : cl.start, n.at);
      const after = t.slice(n.to, nextInClause ? nextInClause.at : cl.end);
      const local = `${before} ${after}`;

      // Metric: "$12.39B in inventory" names it right after; else the nearest before; else later in
      // the clause; else the last one named in an earlier clause.
      const named = n.kind === "money" ? hits.find((h) => h.at >= n.to && /^\s*(?:of|in)\s+(?:\w+\s+)?$/i.test(t.slice(n.to, h.at))) : undefined;
      const hit =
        named ??
        hits.filter((h) => inClause(h) && h.at < n.at).at(-1) ??
        hits.find((h) => inClause(h) && h.at > n.at) ??
        hits.filter((h) => h.at < cl.start).at(-1);
      const metric = hit?.metric;
      // A base year ("grew 28.5% versus FY2023") is not the year a % change is claimed for.
      const claimYears = n.kind === "percent" ? years.filter((y) => !y.base) : years;
      const ownYear = claimYears.find((y) => y.at >= n.to && y.at < (nextInClause?.at ?? cl.end))?.fy;
      const contextYear =
        claimYears.filter((y) => inClause(y) && y.at < n.at).at(-1)?.fy ??
        claimYears.find((y) => inClause(y))?.fy ??
        claimYears.filter((y) => y.at < cl.start).at(-1)?.fy ??
        claimYears.find((y) => y.at >= cl.end)?.fy ??
        (baseYear !== undefined ? baseYear + 1 : latest);
      const fy = ownYear ?? (PRIOR.test(before) ? contextYear - 1 : contextYear);
      const base = { raw: n.raw, start: n.start, end: n.end, context, metric, fiscalYear: fy };
      const out = (status: DraftStatus, note: string, extra: Partial<DraftFigure> = {}) => figures.push({ ...base, status, note, ...extra });

      // Shapes left grey on purpose.
      if (n.kind === "number") return out("unsupported", "no currency or % written; a count or a figure in units this checker can't read");
      if (partYear) return out("unsupported", "names a quarter or part of a year; the cells are annual 10-K figures");
      if (greySentence) return out("unsupported", "a range or an amount shared by several metrics");
      if (/\b(not|never|no)\b|n't\b/i.test(before) && !comparatorOf(before)) return out("unsupported", "a negated claim");
      if (!hit || !metric) return out("unsupported", "its clause names no metric this checker reads");
      const changeWord = CHANGE.test(local) && !LEVEL_LEAD.test(before);
      const lossWord = /\bloss(es)?\b/i.test(hit.text) || /\bloss(es)?\b/i.test(local);

      // Which cell or ratio this number claims.
      let truth: number;
      let label: string;
      let inputs: Fact[];
      let isChange = false;
      if (n.kind === "percent") {
        const level = (/margin/.test(hit.text) ? MARGIN_KEY[metric] : undefined) ?? (SHARE_KEY[metric] && SHARE.test(local) ? SHARE_KEY[metric] : undefined);
        if (level && changeWord) return out("unsupported", "a change in a margin or share: points or percent is unclear");
        isChange = !level && CHANGE.test(local);
        const key = level ?? (isChange ? `${metric}_growth` : undefined);
        if (!key) return out("unsupported", "a percentage with no margin, share or change named");
        if (isChange && baseYear !== undefined && baseYear !== fy - 1) return out("unsupported", `compares FY${fy} with FY${baseYear}; only the year before is on the sheet`);
        const d = derived.find((x) => x.key === key && x.fiscalYear === fy);
        if (!d) return out("unsupported", `no FY${fy} cells to compute it from`);
        if (isChange && INCOME.includes(metric) && (lossWord || d.inputs.some((f) => f.value < 0))) return out("unsupported", "a % change in a loss; up or down is unclear");
        truth = d.percent;
        label = isChange && d.percent > 0 ? describeDerived(d).replace(/ ([\d.]+%)$/, " +$1") : describeDerived(d);
        inputs = d.inputs;
      } else {
        if (changeWord) return out("unsupported", "a change in dollars; this checks levels");
        const f = c.facts.find((x) => x.metric === metric && x.fiscalYear === fy);
        if (!f) return out("unsupported", `no FY${fy} ${metric.replace("_", " ")} cell`);
        truth = f.value;
        label = describeFact(f);
        inputs = [f];
      }

      // Sign. Changes take it from their words ("fell"); a loss is negative; any other level written
      // without a sign is positive, so a 118.5% margin never matches a -118.5% one.
      // Direction words before the number win ("fell 28.5% despite higher inventory"); both at once is grey.
      const dirOf = (x: string) => (DOWN.test(x) && UP.test(x) ? NaN : DOWN.test(x) ? -1 : UP.test(x) ? 1 : 0);
      const lead = dirOf(before);
      const dir = lead === 0 ? dirOf(after) : lead;
      if (isChange && Number.isNaN(dir)) return out("unsupported", "both up and down words around it", { expected: label });
      const wordSign = isChange ? dir : INCOME.includes(metric) && lossWord ? -1 : 0;
      const written = NEGATIVE_WORD.test(before) ? -1 : n.explicitSign ? Math.sign(n.value) : 0;
      if (wordSign && written && wordSign !== written) return out("unsupported", "the written sign conflicts with the wording", { expected: label });
      const sign = written || wordSign || 1;
      const value = sign * Math.abs(n.value) || n.value;
      const op = comparatorOf(before);
      let ok: boolean;
      if (!op) ok = matchesAtPrecision(value, truth, n.decimals, n.value !== 0); // "0.0%" carries no sign
      else if (wordSign && !written) ok = Math.sign(truth) === wordSign && holds(Math.abs(truth), op, Math.abs(value)); // "fell by more than 30%", "a loss of over $10M": the size
      else ok = holds(truth, op, value);

      // Citations after the number (one or several brackets, up to the next number) must each
      // resolve, and only to this number's cells.
      const nextAt = i < nums.length - 1 ? nums[i + 1].at : t.length;
      const parts = cites
        .filter((x) => x.start >= n.end && x.start - s.start < nextAt)
        .flatMap((x) => x.raw.slice(1, -1).split(";"))
        .filter((p) => /\d{10}-\d{2}-\d{6}/.test(p))
        .map((p) => parseCitation(p.trim(), c));
      const bad = parts.find((p) => p.status !== "resolved");
      if (bad) return out("unsupported", `its citation does not resolve: ${bad.note}`, { expected: label });
      if (parts.some((p) => p.facts.some((f) => !inputs.includes(f)))) return out("unsupported", "its citation points to a different cell", { expected: label });

      if (ok) out("verified", "matches its cell", { matched: label });
      else out("wrong", "does not match its cell", { expected: label });
    });
  }
  const count = (st: DraftStatus) => figures.filter((f) => f.status === st).length;
  return { figures, summary: { figures: figures.length, verified: count("verified"), wrong: count("wrong"), unsupported: count("unsupported") } };
}
