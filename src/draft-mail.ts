import { named, title, words } from "./draft-words.ts";
import issuers from "../data/sec-issuers.json" with {type:"json"};
import { EXAMPLES } from "./examples.ts";
import { aliases } from "./draft-grammar.ts";
import type { Company } from "./model.ts";

const key = (s: string) => s.toLowerCase().replace(/[.,]/g,"").replace(/\s+/g," ").trim();
const brand = (s: string) => key(s).replace(/\s*\/[a-z]{2}\/?$/,"")
  .replace(/ (?:inc|corp|co|ltd|plc|llc|incorporated|corporation|limited)$/,"");
const tickers = new Set<string>();
const names = new Set<string>();
for (const [ticker,title] of issuers) {
  tickers.add(ticker);
  names.add(key(title));
  const short = brand(title);
  // A symbol spelling the leading brand in order (CSCO in Cisco)
  // supports a capitalised trading name. Keep mixed-case personal names intact.
  const first = title.split(" ")[0];
  if (/^[A-Z]{5,}$/.test(first) && /^[A-Z]{4,}$/.test(ticker)) {
    let i = 0;
    for (const ch of first) if (ticker[i] === ch) i++;
    if (i === ticker.length) names.add(key(first));
  }
  // Short issuer names collide with ordinary names and "team".
  // Require the legal name or an actual symbol for those ambiguous forms.
  if (short.length > 4 || short === ticker.toLowerCase()) names.add(short);
}
for (const c of EXAMPLES) {
  tickers.add(c.ticker);
  for (const name of [c.name,c.shortName,c.fullName]) if (name) names.add(key(name));
}

const role = /^(?:team|all|everyone|folks)$/i;
const header = /^(subject|to|from|re):\s*(.*)$/i;
const greeting = /^(?:hi|hello|hey|dear|hola|greetings|(?:good\s+)?(?:morning|afternoon|evening))(?=$|[,\s])[,\t ]*/i;
const person = /^(?:[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*|team|all|everyone|folks|the)$/u;
const join = words("and|or");
const recipientsSeparator = new RegExp("\\s*(?:,|&|"+join.source+")\\s*","iu");
export const known = (s:string) => names.has(key(s)) || tickers.has(s);

// The SEC directory is only for resolving who "you" refers to. Never
// scan a heading or a neighbouring sentence for issuer names.
function salutation(line: string) {
  const hello = line.match(greeting)?.[0] ?? "";
  const rest = line.slice(hello.length);
  const comma = rest.search(/,\s+(?=[^,]*\d|(?:you|your|I|according|per)\b)/i);
  const address = comma < 0 ? rest : rest.slice(0,comma);
  const to = address.replace(/[,!.–—-]$/,"").trim().replace(/\s+/g," ");
  if (hello && !rest) return {recipients:[],organization:false,length:line.length};
  if (!to || !hello && !title.test(to.split(" ")[0]) && !(known(to) && address.endsWith(",")) && !role.test(to)) return;
  const organization = /\S +& +\S.* +team$/i.test(to);
  const recipients = known(to) || organization ? [to] : to.split(recipientsSeparator);
  for (const name of recipients) {
    if (known(name) || organization) continue;
    if (/[’']s$/i.test(name) || !name.split(/\s+/).every(w=>person.test(w) || title.test(w))) return;
  }
  return {recipients,organization,length:comma < 0 ? line.length : hello.length+comma+1};
}

const reference = words("you|your|their|they|the company");
export function mailBody(text: string, company: Company, hasFigure: (s:string)=>boolean) {
  const recipients: string[] = [], headers: string[] = [];
  let organization = false, start = text.length, address = "";
  for (const m of text.matchAll(/[^\r\n\u2028\u2029]+/g)) {
    const line = m[0].trim();
    if (!line) continue;
    const head = line.match(header);
    if (head && !hasFigure(head[2])) {
      headers.push(line);
      if (/^(?:to|re)$/i.test(head[1])) recipients.push(...head[2].split(recipientsSeparator));
      continue;
    }
    start = m.index + m[0].indexOf(line);
    const hello = salutation(line);
    if (hello) {
      // Capitalization alone cannot distinguish an address from a
      // qualifier. Keep the ambiguous opener for the paragraph to quote.
      const resolved = hello.recipients.every(name=>role.test(name) || known(name.replace(/ team$/i,"")) ||
        title.test(name.split(" ")[0]) || recipients.some(r=>key(r)===key(name)));
      if (!resolved) address = line.slice(0,hello.length).replace(/,$/,"");
      recipients.push(...hello.recipients);
      organization = hello.organization;
      start += hello.length;
    }
    break;
  }
  const own = aliases(company);
  const selected = new Set([...own.map(key),brand(company.legalName)]);
  const other = recipients.map(n=>n.trim().replace(/^the |\s+team$/gi,"")).find(n=>(known(n) || organization && n.includes("&")) && !selected.has(key(n)));
  const subject = named(own);
  if (/^[ \t]*[\r\n\u2028\u2029][ \t]*[\r\n\u2028\u2029]/.test(text.slice(start).replaceAll("\r\n","\n"))) address = "";
  return {start,headers,address,conflict:(s:string)=>other && reference.test(s) && !subject.test(s) ? other : undefined};
}
