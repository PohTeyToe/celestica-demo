// Context is figureless text outside the claim. A recognised qualifier
// can veto a reading, never supply a metric or loosen the claim grammar.
import currencies from "../data/currencies.json" with {type:"json"};
import { savedScopes } from "./filing-scopes.ts";
import codesByCountry from "../data/region-codes.json" with {type:"json"};
import regions from "../data/regions.json" with {type:"json"};
import { aliases, fiscalYearToken, measures } from "./draft-grammar.ts";
import { known, otherIssuer } from "./draft-mail.ts";
import type { Company } from "./model.ts";

export const documentName = /\b(?:(?:10-[kq]|8-k|20-f|40-f)|sec|edgar|xbrl)\b/gi;
// A day is a calendar point. A month by itself is a reporting period.
const month = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const day = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
export const calendarDate = new RegExp("\\b(?:(?:"+month+")\\.? +"+day+"|"+day+" +(?:"+month+")\\.?)(?:,? +\\d{4})?\\b","gi");
// ISO 3166-1 alpha-2/alpha-3, plus common regional abbreviations.
const places = new Set([...codesByCountry.flat(),"UK","EU","APAC","EMEA","LATAM","MEA","ANZ","NA","GCC"]);
const period = [
  "q[1-4]", "[1-4]q", "h[12]", "[12]h", "quarters?", "qtrs?", "half", "halves", "semiannual", "semiannually",
  month,
  "ytd","ttm","ltm","year to date","trailing","annualiz(?:e|ed|ing)","annualis(?:e|ed|ing)","run rate",
  "daily","weekly","monthly","quarterly","interim",
];
const count = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)";
const relative = [
  "earlier","later","preceding","year (?:immediately )?(?:before|after)",
  "ago","since","until","as of","to date","so far","upcoming","subsequent","forthcoming","rolling",
  "(?:"+count+"|(?:for|over|in|during) an?) (?:(?:fiscal|calendar) )?(?:days?|weeks?|months?|quarters?|halves|half|years?|decades?)",
];
const basis = [
  "deferred","unearned","one offs?","amended","incl","excl","adj","adjusted","non ?gaap","gaap","pro forma","organic","constant currenc(?:y|ies)","normalized","normalised",
  "underlying","core","like for like","standalone","stand alone","exclud(?:ing|es?|ed)","includ(?:ing|es?|ed)",
  "net of","gross of","without","ex(?=[–—-])","recurring","continuing operations","discontinued operations",
];
const scope = [
  "segments?","divisions?","subsidiar(?:y|ies)","regions?","regional","channels?","retail",
  "sites?","plants?","facilit(?:y|ies)","factor(?:y|ies)","locations?","offices?","campus(?:es)?",
  "program(?:me)?s?","platforms?","end markets?","verticals?","solutions?","branch(?:es)?","stores?",
  "warehouses?","depots?","operations?","territor(?:y|ies)","portfolios?","brands?","projects?","departments?",
  "wholesale","distributors?","geographic(?:al)?","domestic","international","overseas","foreign","local","offshore","onshore",
];
const status = [
  "at (?:most|least)","minimum","maximum","doubt(?:s|ed|ful)?","apparent(?:ly)?","never","nearly","almost","as much as",
  "guidance","estimat(?:e[sd]?|ing)","forecasts?","outlook","budgets?","consensus","street",
  "project(?:ed|ions?)","expect(?:s|ed|ations?)?","internal","preliminary","unaudited","restated","revised",
  "rumou?r(?:s|ed)?","unconfirmed","unverified","unofficial","uncertain","unsubstantiated","speculative",
  "ballpark","rough(?:ly)?","approx(?:imate(?:ly)?)?","indicative","illustrative","hypothetical","scenarios?",
  "(?:bull(?:ish)?|bear(?:ish)?|base|best|worst|management|stretch|central|downside|upside|stress|alternative) cases?",
  "what if","drafts?","tentative","provisional","potential","possible","plausible","likely","unlikely",
  "optimistic","pessimistic","upside","downside","sensitivit(?:y|ies)","simulat(?:ed|ion)","modell?ed",
  "guess(?:es)?","guesstimates?","putative","purported","alleged","unvalidated","unapproved",
  "assum(?:es?|ing|ptions?)","proposed","predicted","predicts?",
];
const party = [
  "competitors?","competition","rivals?","industr(?:y|ies)","sectors?",
  "averages?","medians?","percentiles?","quartiles?","cohorts?","comparables?","counterpart(?:y|ies)",
];
const other = [
  "backlogs?","bookings?","orders?","pipeline","arr","ebitda","cash flows?","eps","ebit",
  "each","basis points?","cents",
];
// ISO 3166-1 territories (English CLDR display names, frozen so Node and
// browsers agree), regional names, alternative spellings and adjectives.
const geography = [
  ...regions.map(r=>r.replace(/[.*+?^$()|[\]\\]/g,"\\$&")),
  "Africa","Americas?","Asia","Europe","Oceania","Antarctica","Australasia","Eurasia","Middle East","Far East",
  "Asia Pacific","Pacific","Caribbean","Nordics?","Scandinavia","Baltics?","Balkans?","Benelux","Mediterranean",
  "African","Asian","European","Oceanian","Antarctic","Australasian","Eurasian","Scandinavian","Arab","British",
  "Central America","Latin America","European Union","East Indies","West Indies","West Indian","Latin American",
  "United States of America","Great Britain","England","Scotland","Wales","English","Scottish","Welsh","Britain",
  "Korea","Taiwanese","China","Hong Kong","Macau","Turkey","Vietnam","Russia","Laos","Iran","Czech Republic",
  "Congo","Ivory Coast","Curacao","Kosovo","Palestine","Puerto Rican","Costa Rican","Sri Lankan","New Zealander","Saudi","Emirati","Cape Verdean",
  ...("Afghan Albanian Algerian American Andorran Angolan Antiguan Argentine Argentinian Armenian Australian Austrian Azerbaijani "+
    "Bahamian Bahraini Bangladeshi Barbadian Belarusian Belgian Belizean Beninese Bhutanese Bolivian Bosnian Botswanan Brazilian Bruneian Bulgarian Burkinabe Burundian "+
    "Cambodian Cameroonian Canadian Chadian Chilean Chinese Colombian Comorian Congolese Croatian Cuban Cypriot Czech Danish Djiboutian Dominican Dutch "+
    "Ecuadorian Egyptian Salvadoran Eritrean Estonian Ethiopian Fijian Finnish French Gabonese Gambian Georgian German Ghanaian Greek Grenadian Guatemalan Guinean Guyanese "+
    "Haitian Honduran Hungarian Icelandic Indian Indonesian Iranian Iraqi Irish Israeli Italian Ivorian Jamaican Japanese Jordanian Kazakh Kenyan Kiribati Korean Kuwaiti Kyrgyz "+
    "Lao Laotian Latvian Lebanese Liberian Libyan Lithuanian Luxembourgish Malagasy Malawian Malaysian Maldivian Malian Maltese Marshallese Mauritanian Mauritian Mexican Micronesian Moldovan Mongolian Montenegrin Moroccan Mozambican Burmese "+
    "Namibian Nauruan Nepali Nepalese Nicaraguan Nigerian Nigerien Norwegian Macedonian Omani Pakistani Palauan Palestinian Panamanian Paraguayan Peruvian Philippine Filipino Polish Portuguese Qatari Romanian Russian Rwandan "+
    "Samoan Senegalese Serbian Seychellois Singaporean Slovak Slovenian Somali Spanish Sudanese Surinamese Swedish Swiss Syrian Tajik Tanzanian Thai Togolese Tongan Trinidadian Tunisian Turkish Turkmen Tuvaluan "+
    "Ugandan Ukrainian Uruguayan Uzbek Venezuelan Vietnamese Yemeni Zambian Zimbabwean").split(" "),
];

function vocabulary(words:string[]) {
  return new RegExp("(?<![\\p{L}\\d])(?:"+words.join("|").replaceAll(" ","[ –—-]") + ")(?![\\p{L}\\d])","iu");
}
const finance = vocabulary([...period,...relative,...basis,...scope,...status,...party,...other,...new Set(geography)]);
// All compared SEC facts are USD. Full currency names are from SIX/CLDR.
// Bare denominations are also used without their country adjective.
const denominations = [
  "local currenc(?:y|ies)","sterling","pounds?","francs?","kr[oó]n(?:a|e|er|or|ur|as)","pesos?","rupees?","rou?bles?",
  "dinars?","dirhams?","riyals?","rials?","shillings?","yuan","renminbi","ringgits?","lira","she[kq]els?",
  "florins?","guilders?","manats?","korun(?:as?|y)","zlotys?","reais","reals","lei","leu","kwachas?",
  "rupiahs?","drachmas?","rands?","bol[ií]vars?","escudos?","cedis?","meticals?","c[oó]rdobas?","soles",
];
const escape = (s:string)=>s.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
const foreign = Object.entries(currencies).filter(([code])=>code !== "USD");
const money = vocabulary([...new Set(foreign.flatMap(([,names])=>names.map(escape))),...denominations]);
const codes = foreign.map(([code])=>code).join("|");
// ISO codes are uppercase. After a currency cue, also read "in cad"
// without interpreting ordinary words such as "all" or "try" as codes.
const currencyCode = new RegExp("\\b(?:"+codes+")\\b");
const currencyCue = new RegExp("\\b(?:in |currency:? )("+codes+")\\b","i");
const perUnit = /\bper[ –—-]+(?!(?:my|your|our|his|her|their)\b|(?:the )?(?:annual report|filing|form|10-[kq]|8-k|20-f|40-f|sec|edgar)\b)\p{L}[\p{L}'’-]*/iu;
const byScope = new WeakMap<string[],RegExp>();
function business(text:string, company:Company) {
  const names = company.businessNames ?? savedScopes[company.filings.at(-1)?.accession ?? ""];
  if (!names?.length) return;
  if (!byScope.has(names)) byScope.set(names,vocabulary(names.map(escape)));
  return text.match(byScope.get(names)!)?.[0];
}
const nouns = new RegExp("\\b(?:"+[...measures.keys()].sort((a,b)=>b.length-a.length).join("|")+"|margins?|income|profits?|loss(?:es)?|earnings)\\b","gi");

// A standalone identifier in a label (e.g. "Region 7") is context.
// A bare amount attached to a measure remains an editor row.
export function numberedLabel(text:string) {
  return /\p{L}/u.test(text) && text.search(nouns)<0 && !/\b(?:was|were|is|at|of|to|from) +\d/i.test(text);
}

// All the vocabularies above are strong. These classes require a complement:
// a reporting period, an accounting event, or the head/modifier of a label.
const relativePeriod = /\b(?:this|last|next|prior|previous|current|following) +(?:(?:reporting|calendar) +)?(?:year|quarter|half|month|period|fiscal|fy\d*)\b/i;
const accounting = /\b(?:before|after) +(?:the +)?(?:(?:one[ -]time|currency|restructuring|special|exceptional|merger|noncash) +)?(?:charges?|tax(?:es)?|restatements?|acquisitions?|mergers?|divestitures?|adjustments?|items?|deal|buyout|write[ -]offs?|impairments?|interest|depreciation|amortization|expenses?|costs?|fees?|restructuring)\b/i;
const counted = new RegExp("\\b"+count+"$","i");
const weak = /\b(?:if|will|plans?|targets?|models?|goals?|cases?|growth|business(?:es)?|units?|lines?|products?|partners?|customers?|markets?|manufacturing|hardware|software|services?|suppliers?)\b/gi;
const figureWord = /^(?:measure|figures?|numbers?|amounts?|values?|metrics?|results?|financials?|rates?|totals?|data|only|revenues?|sales|income|profit|margins?|inventory|spending|performance|estimates?)\b/i;
// A courtesy offers help. A condition on the figures still qualifies,
// even if the person who must act is "you" or "we".
const courtesy = /^(?:(?:(?:it|this|that)(?:['’]s| is| would be) )?(?:useful|helpful|convenient|of interest)|(?:it|this|that) helps|you (?:need|want|like|prefer|would like))\b/i;
const meeting = /^(?:for|before|after) +(?:[\p{L}’']+ +){0,3}(?:call|meeting|chat|sync|discussion|review|workshop|presentation|visit|conversation|conference|demo|session|briefing)\b/iu;
function complement(words:string) {
  const label = words.replace(/^#+\s*|^note[: ]+|[ :;,.!?()*/-]+$/gi,"").trim();
  for (const match of label.matchAll(weak)) {
    const left = label.slice(0,match.index).trim();
    const right = label.slice(match.index+match[0].length).trim();
    if (counted.test(left) && /^lines?$/i.test(match[0])) continue;
    if (figureWord.test(right)) return match[0];
    if (/^if$/i.test(match[0])) {
      if ((!left || /[,;:]$/.test(left) || figureWord.test(left)) && !courtesy.test(right)) return match[0];
      continue;
    }
    if (/^plans?$/i.test(match[0]) && /\b(?:my|our|your)$/i.test(left)) {
      if (meeting.test(right)) continue;
      if (/^(?:for|before|after)\b/i.test(right)) return match[0];
    }
    // A label can be followed by its period or audience. A noun inside
    // a prepositional phrase is not the head of the label.
    if (right && !/^(?:for|of|from)(?:$| )/i.test(right)) continue;
    const subject = left.replace(/^.*\bmeasure +for +/i,"");
    if (!/\b(?:for|of|from|in|on|to|at|with|about|how|what|they|we|you|our|a|an)\b/i.test(subject) && !(right && /^the$/i.test(subject))) return match[0];
  }
}

// Return the qualifying words or nothing. Only a heading that explicitly
// lists the item's measure may also name other measures.
export function qualifies(text:string, company:Company, item?:string, explicit=false, heading=true):string | undefined {
  // Personal expectations describe the writer. Remove only that
  // subject and predicate, leaving modifiers in adjoining clauses.
  text = text.replace(/\s+/g," ").replace(/(?<=\S )\b(?:I|we|you) (?:(?:had|have|would|originally|initially) +)*(?:expected|anticipated|forecast(?:ed)?|projected|estimated|budgeted|assumed|predicted|planned|targeted)\b/gi," ");
  text = text.replace(/\b(?:the |your )?(?:U\.S\. |SEC )?(?:(?:annual )?report|filing)\b/gi,"filing");
  const unit = text.match(perUnit) ?? text.match(relativePeriod);
  if (unit) return unit[0];
  const issuer = otherIssuer(text,company);
  // A short trading name can also be an ordinary word (Target).
  if (issuer && (issuer.search(weak)<0 || issuer.includes(" ") || new RegExp(escape(issuer)+"[’']s\\b","i").test(text))) return issuer;
  const denomination = text.match(money);
  if (denomination) return denomination[0];
  const own = aliases(company).sort((a,b)=>b.length-a.length);
  const words = text
    .replace(new RegExp("\\b(?:"+own.map(escape).join("|")+")(?=[^\\p{L}\\d]|$)","giu")," ")
    .replace(/\b(?:usd|(?:u\.?s\.?|united states) dollars?)\b/gi," ")
    .replace(calendarDate,"@").replace(/(?:\bas of +)?@/gi," ")
    .replace(documentName," ").replace(fiscalYearToken," ")
    .replace(/\b(?:[Ff]or|[Ww]ith) (\p{Lu}\p{Ll}+(?:(?:, | and | & )\p{Lu}\p{Ll}+)+)[: ]*$/gu,
      (s,names:string)=>names.split(/, | and | & /).every(n=>finance.test(n) || known(n)) ? s : "")
    .replace(/\s+/g," ").trim();
  const hit = words.match(/\b(?:pre|post|mid)[‐‑–—-]\p{L}+|\bcompany +(?:[a-z]|one|two|three)\b/iu) ??
    words.match(accounting) ?? words.match(finance) ??
    words.match(currencyCode) ?? words.match(currencyCue) ?? words.match(/\d+|\p{Sc}/u);
  if (hit) return hit[0];
  const named = business(words,company) ?? complement(words.replace(nouns,"measure"));
  if (named) return named;
  const comparison = !explicit && words.match(/\b(?:peers?|benchmarks?)\b/i);
  if (comparison) return comparison[0];
  const modal = words.match(/\bthey (?:could|would|might|will)\b/i);
  if (modal) return modal[0];
  for (const [code] of words.matchAll(/(?<![\w;])(?:[A-Z]\.){2,}|(?<![\w;])[A-Z]{2,}(?![\w;])/g)) {
    if (places.has(code.replaceAll(".","")) || known(code)) return code;
  }
  let other: string|undefined;
  for (const [noun] of words.matchAll(nouns)) {
    const name = noun.toLowerCase();
    const measure = measures.get(name);
    const key = measure?.ratio ?? measure?.metric;
    if (key ? key === item : item?.includes(name.replace(/s$/,""))) {
      if (heading) return;
    } else other ??= noun;
  }
  return other;
}
