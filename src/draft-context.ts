// Context is figureless text outside the claim. A recognised qualifier
// can veto a reading, never supply a metric or loosen the claim grammar.
import regions from "../data/regions.json" with {type:"json"};
import { aliases, fiscalYearToken, measures } from "./draft-grammar.ts";
import { known } from "./draft-mail.ts";
import type { Company } from "./model.ts";

export const documentName = /\b(?:(?:10-[kq]|8-k|20-f|40-f)|sec|edgar|xbrl)\b/gi;
const calendar = /\b(?:(?:before|after|this|last|next|previous|following) +)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|yesterday)\b/gi;
const period = [
  "q[1-4]", "[1-4]q", "h[12]", "[12]h", "quarters?", "qtrs?", "half", "halves", "semiannual", "semiannually",
  "jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?",
  "sep(?:t(?:ember)?)?", "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?",
  "ytd","ttm","ltm","year to date","trailing","annualiz(?:e|ed|ing)","annualis(?:e|ed|ing)","run rate",
  "daily","weekly","monthly","quarterly","interim",
];
const relative = ["prior","previous","last","next","before","after","this","current","year ago","earlier","later","following","preceding"];
const basis = [
  "deferred","unearned","one offs?","amended","adj","adjusted","non ?gaap","gaap","pro forma","organic","constant currenc(?:y|ies)","normalized","normalised",
  "underlying","core","like for like","standalone","stand alone","exclud(?:ing|es?|ed)","includ(?:ing|es?|ed)",
  "net of","gross of","ex(?=[–—-])","recurring","continuing operations","discontinued operations",
];
const scope = [
  "segments?","divisions?","units?","business(?:es)?","subsidiar(?:y|ies)","regions?","regional","products?",
  "customers?","channels?","partners?","manufacturing","hardware","software","services?","retail",
  "wholesale","distributors?","suppliers?","geographic(?:al)?","domestic","international","overseas","foreign","local","offshore","onshore",
];
const status = [
  "guidance","estimat(?:e[sd]?|ing)","forecasts?","outlook","targets?","budgets?","plans?","consensus","street",
  "project(?:ed|ions?)","expect(?:s|ed|ations?)?","internal","preliminary","unaudited","restated","revised",
  "assum(?:es?|ing|ptions?)","if","proposed","could","would","might","will","predicted","predicts?",
];
const other = [
  "backlogs?","bookings?","orders?","pipeline","arr","ebitda","cash flows?","eps","ebit",
  "per (?:basic |diluted )?share","per unit","per customer","per machine","each","basis points?","cents","baht","dollars",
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
const finance = vocabulary([...period,...relative,...basis,...scope,...status,...other,...new Set(geography)]);
const nouns = new RegExp("\\b(?:"+[...measures.keys()].sort((a,b)=>b.length-a.length).join("|")+"|margins?|income|profits?|loss(?:es)?|earnings|growth)\\b","gi");

// A standalone identifier in a label (e.g. "Region 7") is context.
// A bare amount attached to a measure remains an editor row.
export function numberedLabel(text:string) {
  return /\p{L}/u.test(text) && text.search(nouns)<0 && !/\b(?:was|were|is|at|of|to|from) +\d/i.test(text);
}

// Return the actual words to quote, or nothing. Fiscal dates are bound
// separately. Compare metric nouns with each item's resolved measure.
export function qualifies(text:string, company:Company, item?:string, explicit=false):string | undefined {
  const dated = /\byear\b/i.test(text) || text.search(fiscalYearToken) >= 0;
  const words = text
    // A meeting time and an audience are not reporting periods or business lines.
    .replace(/\b(?:before|after)\s+(?=(?:we|you|I|they)\s)/gi,match=>dated ? match : " ")
    .replace(/\b(?:could|would)\s+(?=(?:we|you|I)\s)/gi,"")
    .replace(/\bfor (?:a|an) (?:(\p{L}+) )?(?:partner|supplier|vendor|distributor)\s*$/iu,
      (s,industry:string)=>industry && !/^(?:manufacturing|distribution|service)$/i.test(industry) ? s : "")
    .replace(/\b(?:[Ff]or|[Ww]ith) (\p{Lu}\p{Ll}+(?:(?:, | and | & )\p{Lu}\p{Ll}+)+)[: ]*$/gu,
      (s,names:string)=>names.split(/, | and | & /).every(n=>finance.test(n) || known(n)) ? s : "")
    .replace(/^this\b(?!\s+(?:fiscal|year|quarter|half|month|week|period|FY))/i,word=>dated ? word : "")
    .replace(calendar,match=>dated ? match.split(/ +/).slice(0,-1).join(" ") : " ")
    .replace(documentName," ").replace(fiscalYearToken," ")
    .replace(/\s+/g," ");
  const hit = words.match(finance) ?? words.match(/\d+|\p{Sc}/u);
  if (hit) return hit[0];
  // A peer group has no single issuer. An item explicitly naming the
  // selected issuer still identifies its own filing in such a group.
  if (!explicit) {
    const peer = words.match(/\bpeers?\b/i);
    if (peer) return peer[0];
  }
  const own = aliases(company);
  for (const [token] of words.matchAll(/\b(?:[A-Z]\.){2,}|[\p{L}\p{M}]+/gu)) {
    if (token.length < 2 || token === company.ticker || own.includes(token.toLowerCase())) continue;
    if (/^[A-Z.]{2,}$/.test(token) || known(token) && /^\p{Lu}/u.test(token)) return token;
  }
  for (const [noun] of words.matchAll(nouns)) {
    const name = noun.toLowerCase();
    const measure = measures.get(name);
    const key = measure?.ratio ?? measure?.metric;
    if (key ? key !== item : !item?.includes(name.replace(/s$/,""))) return noun;
  }
}
