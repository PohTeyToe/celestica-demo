import { MANUFACTURERS } from "./edgar.ts";
import { EXAMPLES } from "./examples.ts";
import type { Company } from "./model.ts";

// These terms can change the meaning of a number. They are a vocabulary,
// not a grammar. A single hit anywhere affects every result, even if a later
// line names the selected issuer, year or currency again.
const codes = Intl.supportedValuesOf("currency").filter(code => !["USD","ALL","TRY","TOP","MAD","PEN","BOB"].includes(code));
const currency = new RegExp("\\b(?:" + codes.join("|") + "|RMB|CNH)\\b", "i");
const cautions = [
  /\d\.\d{3}\.\d{3}|\b(?:fy\s?\d{2,5}[a-z]+|fy\d{2,3}|fy\d{5}|fiscal ['’]\d{2})\b|\b(?:division|department|international|regional)\b/i,
  /(?<!from )\$\s*[\d,.]+[kmbt]?\s+to\s+\$/i,
  currency, /[€£¥₹₩₽₺₫₱₪฿₦₴]|(?:\b(?!US\$|USD\$)[a-z]{1,4}\$)|\b(?:(?:canadian|australian|hong kong|singapore|new zealand) dollars?|euros?|yen|yuan|renminbi|sterling|pounds?|francs?|rupees?|pesos?|kron[ae]r?|rubles?|reais|constant currency)\b/i,
  /\b(?:quarters?|quarterly|half|halves|semiannual|semi annual|q[1-4]|[1-4]q|h[12]|[12]h|(?:[qh][1-4]|[1-4][qh])(?:fy)?\d{2,4}|ttm|ltm|trailing (?:twelve|12) months?|calendar(?: year)?|cy(?:\d{2,4})?|monthly|weekly|last year|(?:\d+|three|six|nine|twelve) months?)\b/i,
  /\b(?:forecasts?|forecasted|forecasting|guidance|targets?|targeted|expected|expects?|projections?|projected|predicts?|anticipated|estimates?|estimated|will|would|could|should|might|if|probably|likely)\b/i,
  /\b(?:adjusted|non\s*gaap|pro\s*forma|organic|per (?:shares?|employees?|month|unit|day)|eps|per capita|in (?:thousands|millions|billions)|segments?|competitor|excluding|excludes?|except|north america)\b/i,
  /\b(?:not|no|never|neither|nor|without|actually|both|instead|corrections?|corrected|rather than|these (?:figures|amounts|numbers)|all (?:prior |dollar )?(?:figures|amounts|numbers)|(?:this|that) (?:revenue|figure|amount)|(?:is|was|were|are|did|does|do|ca|wo)n['’]t)\b/i,
  /[~≈<>≤≥]|\b(?:up to|at (?:most|least)|over|under|above|below|higher|lower|(?:more|less|fewer|greater) than|between|about|nearly|roughly|approximately|around|circa|approx|exceed(?:s|ed)?)\b/i,
].map(pattern => new RegExp(pattern.source.replaceAll(" ", "\\s+"), pattern.flags));

const names = [
  ...EXAMPLES.map(({name,ticker}) => [ticker, name, name.split(" ")[0]]),
  ["AAPL","Apple"], ["MSFT","Microsoft"], ["NVDA","Nvidia"], ["TSLA","Tesla"], ["AMZN","Amazon"],
  ["GOOG","GOOGL","Alphabet","Google"], ["COST","Costco"], ["INTC","Intel"], ["META","Meta"], ["IBM"],
  ["AMD"], ["Acme"], ["Globex"], ["Contoso"], ["Samsung"], ["ORCL","Oracle"], ["CSCO","Cisco"],
  ["DELL"], ["Ford"], ["WMT","Walmart"], ["ADBE","Adobe"], ["AVGO","Broadcom"],
];
const aliases = new Map(names.flatMap(group => group.map(name => [name.toUpperCase(),group] as const)));
const financial = /^(?:FY|GAAP|SEC|USD|US|R&D|KPI|CEO|INC|LTD|CO|PLC|CORP|REVENUE|SALES|NET|LOSS|PROFIT|MARGIN|GROSS|TOTAL|CAPEX|INCOME|IN|AT|OF|WAS|FOR|AND|THE|IS|TO|AS|RD)$/;

function otherIssuer(text: string, c: Company) {
  const selected = aliases.get(c.ticker) ?? [];
  const own = new Set([c.ticker, ...selected, ...c.name.split(/\s+/), ...c.legalName.split(/\W+/)].map(s => s.toUpperCase()));
  for (const {name,re} of MANUFACTURERS) {
    if (own.has(name.split(" ")[0].toUpperCase())) continue;
    const mention = re.exec(text);
    if (mention) return mention.index;
  }
  for (const m of text.matchAll(/\b[A-Za-z][A-Za-z&]{1,}\b/g)) {
    const token = m[0].toUpperCase();
    if (own.has(token) || financial.test(token)) continue;
    if (aliases.has(token) || /^[A-Z]{2,5}$/.test(m[0])) return m.index;
  }
  // Additional names in issuer positions, even if they aren't a demo ticker.
  const subject = /\b([A-Z][a-zA-Z]+)(?:['’]s)?(?=\s+(?:Inc\.?|Ltd\.?|Corp\.?|LLC|plc|reported|posted|generated|FY\d{4}\b))|(?:^|\n)\s*(?:#+\s*)?([A-Z][a-zA-Z]+):/g;
  for (const m of text.matchAll(subject)) {
    const word = (m[1] ?? m[2]).toUpperCase();
    if (!own.has(word) && !financial.test(word) && !/^(?:FISCAL|COMPARE|FROM|DURING|VERSUS|INVENTORY|CHANGE|GROWTH|YEAR|BRIEF|FIGURES|RESULTS|NOTE|NUMBERS|DRAFT)$/.test(word)) return m.index + m[0].indexOf(m[1] ?? m[2]);
  }
}

// Quote once, using the author's own punctuation. Bound the quote so a long
// paste without sentence breaks cannot displace the results.
export function draftWarning(text: string, c: Company): string | undefined {
  const normalized = text.replace(/[\u200b-\u200d\ufeff]/g, " ").replace(/[\s‐‑‒–—-]/g, " ");
  const hit = cautions.map(re => re.exec(normalized)).filter(m => m !== null).sort((a,b) => a.index - b.index)[0];
  const index = hit?.index ?? otherIssuer(text, c);
  if (index === undefined) return;
  const before = text.slice(Math.max(0, index - 75), index).split(/[\n\r\u2028\u2029]|(?<=[.!?])\s+/).at(-1)!;
  const end = index + (hit?.[0].length ?? 1);
  const tail = text.slice(end, end + 100).split(/[\n\r\u2028\u2029]|(?<=[.!?])\s+/)[0];
  const quote = (before + text.slice(index, end) + tail).trim();
  if (quote.length <= 122 && tail.length < 100 && before.length < 75) return quote;
  return hit?.[0] ? text.slice(index, end) : text.slice(index).match(/^\S+/)?.[0];
}
