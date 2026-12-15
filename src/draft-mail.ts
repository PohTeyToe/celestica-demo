import issuers from "../data/sec-issuers.json" with {type:"json"};
import { EXAMPLES } from "./examples.ts";
import { aliases } from "./draft-grammar.ts";
import type { Company } from "./model.ts";

const key = (s: string) => s.toLowerCase().replace(/[.,]/g,"").replace(/\s+/g," ").trim();
const brand = (s: string) => key(s).replace(/\s*\/[a-z]{2}\/?$/,"")
  .replace(/ (?:inc|corp|co|ltd|plc|llc|incorporated|corporation|limited)$/,"")
  .replace(/ (?:com|systems)$/,"");
const tickers = new Set<string>();
const names = new Set<string>();
for (const [ticker,title] of issuers) {
  tickers.add(ticker);
  names.add(key(title));
  const short = brand(title);
  // Short issuer names collide with ordinary names and "team".
  // Require the legal name or an actual symbol for those ambiguous forms.
  if (short.length > 4 || short === ticker.toLowerCase()) names.add(short);
}
for (const c of EXAMPLES) {
  tickers.add(c.ticker);
  for (const name of [c.name,c.shortName,c.fullName]) if (name) names.add(key(name));
}

const opening = /^\s*(?:hi|hello|dear|hey)[ \t]+([^,\r\n\u2028\u2029!?]+?)[ \t]*(?:,|[.!]?(?=[\r\n\u2028\u2029]|$))/iu;
const closing = /(?:^|[\r\n\u2028\u2029])[ \t]*(?:thanks|thank you|best(?: regards)?|regards|cheers|sincerely),?(?:\s+[-–]?[ \t]*[\p{L}’'-]+(?:[ \t]+[\p{L}’'-]+)?)?\s*$/iu;

// Strip a short opening name and a final sign-off, preserving original
// offsets. A recognized other issuer matters only to "you"/"your" without
// an explicit subject. An unrecognized name is an ordinary addressee.
export function mailBody(text: string, company: Company) {
  const match = text.match(opening);
  const end = text.match(closing)?.index ?? text.length;
  const own = aliases(company);
  const subject = (s: string) => own.some(name=>name && new RegExp(
    "(?:^|\\s)"+name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(?=[’'.,\\s]|$)","i"
  ).test(s));
  let start = 0;
  let other: string | undefined;
  if (match) {
    const name = match[1].trim();
    const recipient = name.replace(/\s+team$/i,"");
    const selected = own.includes(key(recipient)) || key(recipient) === brand(company.legalName);
    const known = names.has(key(recipient)) || tickers.has(recipient);
    const personal = /^[\p{L}\p{M}’'.-]+(?:[ \t]+(?:[\p{Lu}\p{Lo}][\p{L}\p{M}’'.-]*|team))?$/u.test(name) && !/[’']s$/i.test(name);
    if (selected || known || personal) {
      start = match[0].length;
      if (known && !selected) other = recipient;
    }
  }
  return {
    start, end,
    conflict: (s: string) => other && /\byou(?:r)?\b/i.test(s) && !subject(s) ? other : undefined,
  };
}
