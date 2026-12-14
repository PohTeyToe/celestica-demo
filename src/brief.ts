// Builds the account brief from filing cells, and checks each figure against the cells it came from.
// Pure code, no model. Every figure keeps its source cells, so the page can show them on hover.
import { decimal, extractNumbers, matchesAtPrecision } from "./check.ts";
import { type Company, type Fact, type Metric } from "./model.ts";

export type FigureSpec = {
  id: string;
  label: string;
  text: string; // as printed, e.g. "$12.39B" or "+28.5%"
  kind: "money" | "percent";
  sources: Fact[]; // the cells behind it: one for money, two for a ratio or a change
  formula: "value" | "change" | "share";
};

export type Verdict = { status: "verified" | "wrong" | "unverified"; truth?: number; parsed?: number; note: string };

export type Row = { metric: Metric; label: string; main?: FigureSpec; mainNote?: string; side?: FigureSpec; sideLabel?: string };

export type Brief = {
  fiscalYear: number;
  years: number[];
  headline: { text: string; figures: FigureSpec[] };
  rows: Row[];
  filing: Company["filings"][number] | undefined;
};

export function fmtMoney(v: number): string {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${decimal(a / 1e3, 0)}K`;
  return v < 0 ? `-${s}` : s;
}
export const fmtPct = (p: number, signed = false) => `${signed && p > 0 ? "+" : ""}${decimal(p)}%`;

export const yearsOf = (c: Company) => [...new Set(c.facts.filter((f) => f.metric === "revenue").map((f) => f.fiscalYear))].sort((a, b) => a - b);
export const cell = (c: Company, m: Metric, fy: number) => c.facts.find((f) => f.metric === m && f.fiscalYear === fy);

// The true value a figure claims, recomputed from its cells (never from the printed text).
export function truthOf(f: FigureSpec): number | undefined {
  const [a, b] = f.sources;
  if (f.formula === "value") return a?.value;
  if (!a || !b || b.value === 0) return undefined;
  if (f.formula === "change") return ((a.value - b.value) / Math.abs(b.value)) * 100;
  return (a.value / b.value) * 100;
}

/** Parse the printed figure back and match it, at the precision printed, against its own cells. */
export function verifyFigure(f: FigureSpec): Verdict {
  const truth = truthOf(f);
  if (truth === undefined) return { status: "unverified", note: "no filing cell behind it" };
  const nums = extractNumbers(f.text);
  if (nums.length !== 1) return { status: "unverified", truth, note: "could not read the printed number" };
  const n = nums[0];
  if (n.value === 0 && truth !== 0) return { status: "unverified", truth, parsed: n.value, note: "display precision erased a nonzero value" };
  const kindOk = f.kind === "money" ? n.kind === "money" : n.kind === "percent";
  const ok = kindOk && matchesAtPrecision(n.value, truth, n.decimals, n.explicitSign);
  return ok ? { status: "verified", truth, parsed: n.value, note: "matches its cell" } : { status: "wrong", truth, parsed: n.value, note: "does not match its cell" };
}

function money(id: string, label: string, f: Fact | undefined): FigureSpec | undefined {
  return f && { id, label, text: fmtMoney(f.value), kind: "money", sources: [f], formula: "value" };
}
function ratio(id: string, label: string, a: Fact | undefined, b: Fact | undefined, formula: "change" | "share"): FigureSpec | undefined {
  if (!a || !b || b.value === 0) return undefined;
  const spec: FigureSpec = { id, label, text: "", kind: "percent", sources: [a, b], formula };
  spec.text = fmtPct(truthOf(spec)!, formula === "change");
  return spec;
}

export function buildBrief(c: Company, fiscalYear?: number): Brief {
  const years = yearsOf(c);
  const fy = fiscalYear && years.includes(fiscalYear) ? fiscalYear : years.at(-1)!;
  const at = (m: Metric, y = fy) => cell(c, m, y);
  const rev = at("revenue");
  const rows: Row[] = [
    { metric: "revenue", label: "Revenue", main: money("rev", "Revenue", rev), side: ratio("rev_g", "Revenue change vs prior year", rev, at("revenue", fy - 1), "change"), sideLabel: `vs FY${fy - 1}` },
    { metric: "gross_profit", label: "Gross margin", main: ratio("gm", "Gross margin", at("gross_profit"), rev, "share"), side: money("gp", "Gross profit", at("gross_profit")), sideLabel: "gross profit" },
    { metric: "operating_income", label: "Operating margin", main: ratio("om", "Operating margin", at("operating_income"), rev, "share"), side: money("oi", "Operating income", at("operating_income")), sideLabel: "operating income" },
    { metric: "net_income", label: "Net income", main: money("ni", "Net income", at("net_income")), side: ratio("nm", "Net margin", at("net_income"), rev, "share"), sideLabel: "net margin" },
    { metric: "rd_expense", label: "R&D", main: ratio("rd", "R&D as share of revenue", at("rd_expense"), rev, "share"), mainNote: "of revenue", side: money("rd_v", "R&D expense", at("rd_expense")), sideLabel: "spent" },
    { metric: "capex", label: "Capital spending", main: ratio("cx", "Capital spending as share of revenue", at("capex"), rev, "share"), mainNote: "of revenue", side: money("cx_v", "Capital spending", at("capex")), sideLabel: "spent" },
    { metric: "inventory", label: "Inventory", main: money("inv", "Inventory at year end", at("inventory")), mainNote: "at year end", side: ratio("inv_g", "Inventory change vs prior year", at("inventory"), at("inventory", fy - 1), "change"), sideLabel: `vs FY${fy - 1}` },
  ];
  return { fiscalYear: fy, years, headline: headline(c, fy), rows, filing: c.filings.find((f) => f.accession === rev?.accession) };
}

/** One finding, under 12 words, every number in it tied to cells. */
export const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

export function headline(c: Company, fy: number): { text: string; figures: FigureSpec[] } {
  const name = c.name;
  const whose = possessive(name);
  const rev = cell(c, "revenue", fy);
  const revPrev = cell(c, "revenue", fy - 1);
  const oi = cell(c, "operating_income", fy);
  const oiPrev = cell(c, "operating_income", fy - 1);
  const g = ratio("h_rev_g", "Revenue change", rev, revPrev, "change");
  const og = ratio("h_oi_g", "Operating income change", oi, oiPrev, "change");
  const rv = money("h_rev", "Revenue", rev);
  if (!rv) return { text: `${name} has no revenue on file in its 10-K data.`, figures: [] };
  if (g && og && oi && oiPrev && oi.value > 0 && oiPrev.value > 0 && truthOf(g)! > 0 && truthOf(og)! > truthOf(g)!) {
    const og2 = { ...og, text: fmtPct(truthOf(og)!) };
    const g2 = { ...g, text: fmtPct(truthOf(g)!) };
    return { text: `${whose} FY${fy} operating income rose ${og2.text} on ${g2.text} more revenue.`, figures: [og2, g2] };
  }
  if (g && truthOf(g)! < 0) {
    const g2 = { ...g, text: fmtPct(Math.abs(truthOf(g)!)) };
    // printed without a sign after "fell": check by size against the cells
    return { text: `${whose} FY${fy} revenue fell ${g2.text} to ${rv.text}.`, figures: [g2, rv] };
  }
  if (g) {
    const g2 = { ...g, text: fmtPct(truthOf(g)!) };
    return { text: `${whose} FY${fy} revenue grew ${g2.text} to ${rv.text}.`, figures: [g2, rv] };
  }
  return { text: `${name} reported FY${fy} revenue of ${rv.text}.`, figures: [rv] };
}

export const wordCount = (s: string) => s.trim().split(/\s+/).length;

export const draftIntro = "Hi Dana,\n\nAhead of Thursday, here are the numbers I'd open with.";
export const draftClosing = "Happy to walk through where Celestica fits.";

/**
 * A short email draft a seller might send, one metric per sentence, each sentence naming its year.
 * stale=true writes last year's numbers under this year's label: the mistake every memory-only
 * draft made in the December test. It is a simulation and the page says so.
 */
export function draftEmail(c: Company, fy: number, stale = false): string {
  const src = stale ? fy - 1 : fy;
  const at = (m: Metric, y = src) => cell(c, m, y);
  const share = (m: Metric) => {
    const a = at(m), r = at("revenue");
    return a && r && r.value ? fmtPct((a.value / r.value) * 100) : undefined;
  };
  const rev = at("revenue"), prev = at("revenue", src - 1);
  const lines: string[] = [];
  if (rev) lines.push(`In FY${fy}, ${c.name} booked revenue of ${fmtMoney(rev.value)}${prev && prev.value ? `, a change of ${fmtPct(((rev.value - prev.value) / Math.abs(prev.value)) * 100, true)} on the year` : ""}.`);
  const gm = share("gross_profit");
  if (gm) lines.push(`Gross margin in FY${fy} was ${gm}.`);
  const om = share("operating_income");
  if (om) lines.push(`Operating margin in FY${fy} was ${om}.`);
  const ni = at("net_income");
  if (ni) lines.push(`Net ${ni.value < 0 ? "loss" : "income"} for FY${fy} came to ${fmtMoney(Math.abs(ni.value))}.`);
  const rd = share("rd_expense");
  if (rd) lines.push(`R&D in FY${fy} ran at ${rd} of revenue.`);
  const inv = at("inventory");
  if (inv) lines.push(`Inventory at the end of FY${fy} stood at ${fmtMoney(inv.value)}.`);
  return [draftIntro, lines.join(" "), draftClosing].join("\n\n");
}
