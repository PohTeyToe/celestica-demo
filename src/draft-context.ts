// Context is figureless text outside the claim. A recognised qualifier
// can veto a reading, never supply a metric or loosen the claim grammar.
import currencies from "../data/currencies.json" with {type:"json"};
import { savedScopes } from "./filing-scopes.ts";
import codesByCountry from "../data/region-codes.json" with {type:"json"};
import regions from "../data/regions.json" with {type:"json"};
import { aliases, fiscalYearToken, measures } from "./draft-grammar.ts";
import { meeting, neutral } from "./draft-surround.ts";
import { clause, documentName, escape, named, personName, startsWithVerb, words as wholeWords } from "./draft-words.ts";
import { known, otherIssuer } from "./draft-mail.ts";
import type { Company } from "./model.ts";

// A day is a calendar point. A month by itself is a reporting period.
const month = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const day = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
export const calendarDate = new RegExp("\\b(?:(?:"+month+")\\.? +"+day+"|"+day+" +(?:"+month+")\\.?)(?:,? +\\d{4})?\\b","gi");
// ISO 3166-1 alpha-2/alpha-3, plus common regional abbreviations.
const places = new Set(codesByCountry.flat());
const period = [
  "q[1-4]", "[1-4]q", "h[12]", "[12]h", "quarters?", "qtrs?", "half", "halves", "semiannual", "semiannually",
  month,
  "ytd","ttm","ltm","year to date","trailing","annualiz(?:e|ed|ing)","annualis(?:e|ed|ing)","(?:run|exit|entry) rate",
  "daily","weekly","monthly","quarterly","interim",
];
const count = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)";
const relative = [
  "earlier","later","year (?:immediately )?(?:before|after)",
  "ago","since","until","as of","to date","so far","upcoming","subsequent","forthcoming","rolling",
  "(?:"+count+"|(?:for|over|in|during) an?) (?:(?:fiscal|calendar) )?(?:days?|weeks?|months?|quarters?|halves|half|years?|decades?)",
];
const basis = [
  "blend(?:ed|s|ing)","(?:strip(?:s|ped|ping)?|leav(?:e|es|ing)|tak(?:e|es|ing)) out","deferred","unearned","one offs?","amended","incl","excl","adj","adjusted","non ?gaap","gaap","pro forma","organic","constant currenc(?:y|ies)","normalized","normalised",
  "underlying","core","like for like","standalone","stand alone","exclud(?:ing|es?|ed)","includ(?:ing|es?|ed)",
  "omit(?:s|ted|ting)?","net of","gross of","without","ex(?=[–—-])","recurring","continuing operations","discontinued operations",
];
const scope = [
  "verticals?","segments?","divisions?","subsidiar(?:y|ies)","regions?","regional","channels?","retail",
  "wholesale","distributors?","geographic(?:al)?","domestic","international","overseas","foreign","local","offshore","onshore",
];
const status = [
  "at (?:most|least)","minimum","maximum","doubt(?:s|ed|ful)?","apparent(?:ly)?","never","nearly","almost","as much as",
  "guidance","estimat(?:e[sd]?|ing)","forecast(?:s|ed|ing)?","outlook","budget(?:s|ed|ing)?","consensus","street",
  "project(?:ed|ions?)","expect(?:s|ed|ations?)?","internal","preliminary","unaudited","restated","revised",
  "rumou?r(?:s|ed)?","unconfirmed","unverified","unofficial","uncertain","unsubstantiated","speculative",
  "ballpark","give or take","back of (?:the )?envelope","mid ?point","roughly","approx(?:imate(?:ly)?)?","indicative","illustrative","hypothetical","scenarios?",
  "(?:bull(?:ish)?|bear(?:ish)?|base|best|worst|management|stretch|central|downside|upside|stress|alternative) cases?",
  "what if","tentative","provisional","optimistic","pessimistic","upside","downside","sensitivit(?:y|ies)","simulat(?:ed|ion)","modell?ed",
  "directional","aspirations?","wishful","commitments?","conditional","pending","guess(?:es)?","guesstimates?","putative","purported","alleged","unvalidated","unapproved",
  "(?:not|never) (?:final|actual|audited|verified|confirmed|filed)","subject to","assum(?:es?|ing|ptions?)","proposed","predicted","predicts?",
];
const party = [
  "analysts?","bankers?","(?:buy|sell) side","competitors?","competition","rivals?","industr(?:y|ies)","sectors?",
  "averages?","medians?","percentiles?","quartiles?","cohorts?","comparables?","counterpart(?:y|ies)",
];
const other = [
  "backlogs?","bookings?","orders?","pipeline","arr","ebitda","cash flows?","eps","ebit",
  "basis points?","cents",
];
// ISO 3166-1 territories (English CLDR display names, frozen so Node and
// browsers agree), regional names, alternative spellings and adjectives.
const geography = [
  "UK","EU","APAC","EMEA","LATAM","MEA","ANZ","GCC",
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

function vocabulary(list:string[],flags="i") {
  return wholeWords(list.join("|").replaceAll(" ","[ –—-]"),flags);
}
const modifier = vocabulary([
  "sites?","plants?","facilit(?:y|ies)","factor(?:y|ies)","locations?","offices?","campus(?:es)?",
  "program(?:me)?s?","platforms?","end markets?","solutions?","branch(?:es)?","stores?",
  "warehouses?","depots?","operations?","territor(?:y|ies)","portfolios?","brands?","projects?","departments?",
  "drafts?","rough","potential","possible","plausible","likely","unlikely",
],"gi");
const finance = vocabulary([...period,...relative,...basis,...scope,...status,...party,...other,...new Set(geography)]);
// All compared SEC facts are USD. Full currency names are from SIX/CLDR.
// Bare denominations are also used without their country adjective.
const denominations = [
  "loonies","toonies","quid","local currenc(?:y|ies)","sterling","pounds?","francs?","kr[oó]n(?:a|e|er|or|ur|as)","pesos?","rupees?","rou?bles?",
  "dinars?","dirhams?","riyals?","rials?","shillings?","yuan","renminbi","ringgits?","lira","she[kq]els?",
  "florins?","guilders?","manats?","korun(?:as?|y)","zlotys?","reais","reals","lei","leu","kwachas?",
  "rupiahs?","drachmas?","rands?","bol[ií]vars?","escudos?","cedis?","meticals?","c[oó]rdobas?","soles",
];
const foreign = Object.entries(currencies).filter(([code])=>code !== "USD");
const money = vocabulary([...new Set(foreign.flatMap(([,names])=>names.map(escape))),...denominations]);
const codes = new Set(foreign.map(([code])=>code));
const perUnit = /\bper[ –—-]+(?:(?:basic|diluted|active|occupied|full[ -]time|available|square|metric|licensed|registered|paid) +)?(?:share|employee|worker|technician|capita|customer|client|account|subscriber|user|member|team|person|patient|visit|bed|seat|site|location|store|facility|kiosk|vehicle|unit|item|device|machine|workstation|licen[sc]e|port|rack|wafer|chip|order|transaction|shipment|contract|dollar|ton|tonne|pound|gallon|mile|foot|meter|hour|day|week|month|quarter|year)s?\b(?!['’])/i;
const nouns = wholeWords([...measures.keys()].sort((a,b)=>b.length-a.length).join("|")+"|margins?|income|profits?|loss(?:es)?|earnings","gi");

// A standalone identifier in a label (e.g. "Region 7") is context.
// A bare amount attached to a measure remains an editor row.
export function numberedLabel(text:string) {
  return /\p{L}/u.test(text) && text.search(nouns)<0 && !/\b(?:was|were|is|at|of|to|from) +\d/i.test(text);
}

// Resolve explicit references first. A pronoun with a predicate can
// refer back to a claim. A separate nominal fragment following a claim
// must be a recognizable aside, otherwise it restricts the amount.
// Check subjects in a main clause and after a complementizer or colon.
const subject = /(?:^| that |: )(it|that|this|they|these|those|which) +(.+)$/i;
const closing = /^(?:thank(?:s| you)|congrat(?:s|ulations)|many thanks|much appreciated|cheers|(?:kind |best |warm )?(?:regards|wishes)|best|sincerely)(?=$|[,!]| +(?:again|for|so much|on|to)\b)/i;
export function followUp(text:string,company:Company) {
  const phrase=text.trim().replace(/[.?!]+$/,"").replace(/\s+/g," ");
  if (!phrase || closing.test(phrase)) return;
  const ref=phrase.match(subject);
  if (ref && (/^(it|they)$/i.test(ref[1]) || startsWithVerb(ref[2]) || pronoun.test(phrase))) {
    // A possessive meeting object concerns the reader's appointment.
    const object=ref[2].slice(ref[2].indexOf(" ")+1);
    if (/^(?:my|our|your) /i.test(object) && meeting.test("for "+object)) return;
    if (points(phrase) || qualifies(phrase,company,undefined,false,"note")) return "note";
    return;
  }
  if (clause(phrase) || phrase.search(fiscalYearToken)>=0) return;
  if (personName(phrase) || neutral(phrase,true,company)) return "note";
  return "fragment";
}

const copula = /\b(?:is|are|was|were|(?:it|that)['’]s|(?:these|those)['’]re)\b/i;
const attribute = /(?:^|\bnote )(?:the )?(?:currency|basis|source|rate|period|units?|scope|data)(?=$|:| +(?:is|are|was|were|\w+(?:ed|s))\b)/i;
const pronoun = /\b(?:these|those|both|each|this|that|all)(?=$|[,.'’]| +(?:is|are|was|were|\w+ed|\w+(?<!ing)s)\b| +(?:as|from|in|to|on|of|for|before|after|pre|post) +\w)/i;
export function points(text:string) {
  if (/\babove\b/i.test(text)) return "above";
  if (/\b(?:below|following(?! up)|what follows)\b/i.test(text)) return "below";
  if (/^(?:note: *)?everything\b/i.test(text) || /\b(?:attached|all (?:figures|numbers|amounts)|throughout|in this (?:note|email|message|draft))\b/i.test(text)) return "all";
  const phrase = text.replace(/^[^\p{L}\p{M}\p{N}_\p{Sc}]+|[.!?)]+$/gu,"").replace(/^note: */i,"");
  if (/^(?:these|those|both|each) (?!\w+(?:s|ing)\b)/i.test(phrase) || attribute.test(phrase) || pronoun.test(text) || /\b(?:figures?|numbers?|amounts?|totals?|results?)\b/i.test(text) ||
      /\bit(?:['’]s| is| was)\b|\S +it +(?:on|from|in|as|to|at)\b/i.test(text)) return "local";
  // Short nominal and prepositional fragments, including a bare qualifier.
  const first = phrase.match(finance);
  if (/^(?:\S+|(?:per|excluding|including|\w+ed (?:on|in|to|from|as)|as of|net of|gross of) .+|.*\bonly|(?:the )?\S+ (?:quarter|half|year|units?|segment|estimates?|approved|basis|rate|period|source|currency|scope))$/i.test(phrase) ||
      /^(?:from|in|on|for|before|after|without) (?:\S+ ){0,3}\S+$/i.test(phrase) ||
      first?.index===0 && /^(?:$|,| +(?:for|from|of|in|only|yet|annualized)\b)/i.test(phrase.slice(first[0].length)) ||
      phrase.search(nouns)===0 || /^(?:\w+ +\d+\b|(?:the )?year |this year |\p{Sc})/iu.test(phrase)) return "local";
}

const relativePeriod = /\b(?:this|last|next|prior|previous|current|following|preceding) +(?:(?:reporting|calendar) +)?(?:year|quarter|half|month|period|fiscal|fy\d*)\b/i;
const event = /\b(?:pre|mid|post|before|after)[ ‐‑–—-]+(?:the +)?(?:(?:special|exceptional|one-time|restructuring|currency) +)?(?:tax\w*|charges?|items?|deal|acquisition|merger|divestiture|buyout|SBC|(?:adjustment|restatement|impairment|write-off)s?|restructuring|quarter|month|year|cycle|period|half)\b/i;
const weak = /\b(?:if|will|plans?|targets?|models?|goals?|cases?|growth|business(?:es)?|units?|lines?|products?|partners?|customers?|markets?|manufacturing|hardware|software|services?|suppliers?)\b/gi;
const measure = /^(?:measure|figures?|numbers?|amounts?|values?|metrics?|results?|financials?|rates?|totals?|data|only|performance|estimates?|economics|output)\b/i;
const commonSegment = /^(?:enterprise|communications|industrial|land|space|product|service|devices|systems)$/i;
const courtesy = /^(?:(?:(?:it|this|that)(?:['’]s| is| would be) )?(?:useful|helpful|convenient|of interest)|(?:it|this|that) helps|you (?:need|want|like|prefer|would like))\b/i;
const placeholder = new RegExp("\\b(?:company|issuer|entity|firm|vendor|supplier|account) +(?:[a-z]|"+count+")\\b","i");
const schedule = new RegExp("\\bdates? +in +(?:"+month+")\\b","gi");
const numberedLine = new RegExp("\\b"+count+" +lines?\\b","i");
const byScope = new WeakMap<string[],RegExp>();
function complement(words:string, company:Company, mode:string) {
  const names = company.businessNames ?? savedScopes[company.filings.at(-1)?.accession ?? ""] ?? [];
  if (!byScope.has(names) && names.length) byScope.set(names,vocabulary(names.map(escape),"gi"));
  const label = words.replace(/^(?:re|fw|fwd): +|^#+\s*|[ :;,.!?()*/-]+$/gi,"").replace(nouns,"measure").replace(numberedLine,"").trim();
  for (const pattern of [byScope.get(names),modifier,weak]) {
    if (!pattern) continue;
    for (const m of label.matchAll(pattern)) {
      const word=m[0], left=label.slice(0,m.index).trim(), right=label.slice(m.index+word.length).trim();
      if (measure.test(right)) return word;
      if (pattern===modifier) {
        if (mode==="note" && !right && /\b(?:one|the \w+)$/i.test(left)) return word;
        continue;
      }
      if (pattern!==weak) {
        if (!commonSegment.test(word) || !left && !right || /\b(?:segment|business|division)$/i.test(left) || /^(?:segment|business|division)\b/i.test(right)) return word;
      } else if (/^if$/i.test(word)) {
        if ((!left || /[,;:]$/.test(left) || measure.test(left)) && !courtesy.test(right)) return word;
      } else if (/^plans?$/i.test(word) && /\b(?:my|our|your)$/i.test(left)) {
        if (!meeting.test(right) && /^(?:for|before|after)\b/i.test(right)) return word;
      } else if ((!right || /^(?:for|of|from)(?:$| )/i.test(right)) && !meeting.test(right) && !commonSegment.test(left) &&
          !/\b(?:for|of|from|in|on|to|at|with|about|how|what|they|we|you|our|a|an)\b/i.test(left.replace(/^measure for /i,""))) return word;
    }
  }
}

// Labels need no pointer. Codes that double as ordinary words require
// a denomination cue or an isolated label. Only a label listing the
// item's measure may name other measures alongside it.
export function qualifies(text:string, company:Company, item?:string, explicit=false, mode:"label"|"note"="label"):string | undefined {
  // A comparison with a personal expectation is not the source of the figure.
  // Preserve any qualifiers outside that clause.
  text = text.replace(/\s+/g," ").replace(/^note: +/i,"")
    .replace(/\b((?:than|where|as|(?:matches|match|beats?|exceeds?|close to|consistent with) what) )(?:I|we|you) (?:\w+ly |had |have )*(?:expected|forecast|projected|budgeted|estimated|assumed)(?=$|[.,;]| +(?:it|them)\b)/gi,"$1");
  const direct = text.match(money) ?? text.match(/\b(?:10-Q|8-K)\b|^each$/i) ?? text.match(perUnit) ?? text.match(relativePeriod);
  if (direct) return direct[0];
  const issuer = otherIssuer(text,company);
  if (issuer && (issuer!==issuer.toLowerCase() || text===issuer || issuer.includes(" ") || /[’']s\b/i.test(text)) &&
      (issuer.search(weak)<0 || issuer.includes(" ") || new RegExp(escape(issuer)+"[’']s\\b","i").test(text))) return issuer;
  const own = aliases(company);
  const words = text.replace(named(own,"gi")," ")
    .replace(/\b(?:usd|(?:u\.?s\.?|united states) dollars?)\b/gi," ")
    .replace(calendarDate,"@").replace(/(?:\bas of +)?@/gi," ")
    .replace(documentName," ").replace(fiscalYearToken," ")
    .replace(/\b(?:[Ff]or|[Ww]ith) (\p{Lu}\p{Ll}+(?:(?:, | and | & )\p{Lu}\p{Ll}+)+)[: ]*$/gu,
      (s,names:string)=>names.split(/, | and | & /).every(n=>finance.test(n) || known(n)) ? s : "")
    .replace(/\b\d+ +(?=figures|numbers|amounts|results)/gi," ").replace(schedule," ")
    .replace(/\s+/g," ").trim();
  const hit = words.match(finance) ?? words.match(event) ?? words.match(placeholder) ??
    (copula.test(words) && points(words) ? words.match(/\b(?:before|after|pre|post)[ -]+\w+/i) : null) ??
    words.match(/\b(?:could|would|might)(?! +not)\b|\bprojects +(?:for|that)\b|\bonly$|\d+|\p{Sc}/iu);
  if (hit) return hit[0];
  // A bare attribution can name an issuer outside the SEC snapshot.
  const source = words.match(/^(?:(?:[A-Z][a-z]+ +)*[A-Z][a-z]+['’]s|(?:Above|Below|Attached) (?:is|are) [A-Z][\w.-]+)(?= *[:,]|$)/);
  if (source) return source[0];
  const modifier = complement(words,company,mode) ?? (!explicit && words.match(/\b(?:peers?|benchmarks?)\b/i)?.[0]);
  if (modifier) return modifier;
  for (const m of words.matchAll(/\b(?:[A-Z]\.){2,}|\b[A-Za-z]{2,}\b/g)) {
    const code=m[0].replaceAll(".",""), before=words.slice(0,m.index), after=words.slice(m.index+m[0].length);
    if (places.has(code) || codes.has(code.toUpperCase())) {
      if (/\b(?:in|to|converted|currency(?: is)?:?) $/i.test(before) ||
          code===code.toUpperCase() && !before && !/\w/.test(after)) return code;
    } else if (/^[A-Z]+$/.test(code) && known(code)) return code;
  }
  const listed = words.match(nouns) ?? [];
  const others = listed.filter(noun=>{
    const name = noun.toLowerCase(), metric = measures.get(name), key = metric?.ratio ?? metric?.metric;
    return key ? key!==item : !item?.includes(name.replace(/s$/,""));
  });
  if (mode!=="label" || listed.length===others.length) return others[0];
}
