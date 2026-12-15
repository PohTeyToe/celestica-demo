import { named, title, words, type Note } from "./draft-words.ts";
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
export const header = /^(subject|to|from|re):\s*(.*)$/i;
const greeting = /^(?:hi|hello|hey|dear|hola|greetings|(?:good\s+)?(?:morning|afternoon|evening))(?=$|[,\s])[,\t ]*/i;
const person = /^(?:[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*|team|all|everyone|folks|the)$/u;
const join = words("and|or");
const recipientsSeparator = new RegExp("\\s*(?:,|&|"+join.source+")\\s*","iu");
export const known = (s:string) => names.has(key(s)) || tickers.has(s);

// Resolve only the address, never surrounding prose, against the directory.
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
export function mailBody(text: string, company: Company) {
  const recipients: string[] = [], subjects: Note[] = [], headers: Note[] = [];
  const own = aliases(company);
  const selected = new Set([...own.map(key),brand(company.legalName)]);
  const recipient = (n:string) => n.trim().replace(/^the |\s+team$/gi,"");
  const rival = (n:string) => known(n) && !selected.has(key(n));
  let start = text.length, address: Note | undefined, organization = false;
  const blank = /^(?:[ \t]*(?:\r?\n|\r(?!\n)|[\u2028\u2029])){2}/;
  // A blank closes the envelope, as does the first non-header line.
  // A lone To/From attached directly to prose could be a list label.
  let envelope = true;
  for (const m of text.matchAll(/[^\r\n\u2028\u2029]+/g)) {
    const line = m[0].trim();
    if (!line) continue;
    const offset = m.index + m[0].indexOf(line);
    const after = text.slice(offset+line.length);
    const head = envelope && line.match(header);
    if (head) {
      const subject = /^(?:subject|re)$/i.test(head[1]);
      const next = after.trimStart().match(/^[^\r\n\u2028\u2029]*/)?.[0] ?? "";
      if (subject || headers.length || !next || blank.test(after) || header.test(next) ||
          greeting.test(next) || /@/.test(head[2]) || person.test(head[2])) {
        const note = {text:line,offset};
        headers.push(note);
        if (subject && head[2]) subjects.push(note);
        if (/^to$/i.test(head[1])) recipients.push(...head[2].split(recipientsSeparator));
        envelope = !blank.test(after);
        continue;
      }
    }
    start = m.index;
    const hello = salutation(line);
    if (hello) {
      // An address header cannot vouch for arbitrary capitalised text.
      // Keep ambiguous inline names, compound addresses and other issuers.
      const [name] = hello.recipients;
      const [honorific,surname,extra] = name?.split(" ") ?? [];
      const separate = hello.length===line.length && blank.test(after);
      const personal = !extra && (title.test(honorific) ? !!surname :
        person.test(honorific) && (separate || !surname && recipients.some(r=>key(r)===key(name))));
      const resolved = !name || hello.recipients.length === 1 && !rival(recipient(name)) &&
        (role.test(name) || selected.has(key(recipient(name))) || personal);
      if (!resolved) {
        const note = {text:line.slice(0,hello.length).replace(/,$/,""),offset};
        if (hello.recipients.some(n=>rival(recipient(n)))) subjects.push(note);
        else address = note;
      }
      recipients.push(...hello.recipients);
      organization = hello.organization;
      start = offset + hello.length;
    }
    break;
  }
  const other = recipients.map(recipient).find(n=>rival(n) || organization && n.includes("&") && !selected.has(key(n)));
  const subject = named(own);
  return {start,headers,subjects,address,conflict:(s:string)=>other && reference.test(s) && !subject.test(s) ? other : undefined};
}
