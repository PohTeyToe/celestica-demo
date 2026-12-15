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
function salutation(line: string, separate: boolean) {
  const hello = line.match(greeting)?.[0] ?? "";
  const rest = line.slice(hello.length);
  const comma = rest.search(/,\s+(?=[^,]*\d|(?:you|your|I|according|per)\b)/i);
  const address = comma < 0 ? rest : rest.slice(0,comma);
  const to = address.replace(/[,!.–—-]$/,"").trim().replace(/\s+/g," ");
  if (hello && !rest) return {recipients:[],organization:false,length:line.length};
  const signed = comma < 0 && /[,–—-]$/.test(address);
  if (!to || !hello && !title.test(to.split(" ")[0]) && !role.test(to) &&
      !(signed && (separate || person.test(to) || known(to)))) return;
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
  function identified(name: string, separate: boolean) {
    const who = recipient(name);
    if (rival(who)) return false;
    if (role.test(name) || selected.has(key(who))) return true;
    // A named team needs an issuer. "Name and team" is two recipients.
    if (who!==name) return false;
    const parts = name.split(" ");
    const titled = title.test(parts[0]);
    if (titled) {
      // A professional role with a surname is an address. For a
      // courtesy title, require a full name or a matching To address.
      if (/^(?:sir|madam|dr|prof|professor)\.?$/i.test(parts[0]) && parts.length<=2) return true;
      parts.shift();
    }
    if (!parts.length || !parts.every(w=>person.test(w) && !role.test(w))) return false;
    if (recipients.some(r=>key(r)===key(name))) return true;
    return separate && (!titled || parts.length>=2);
  }

  let start = text.length, organization = false;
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
          greeting.test(next) || /@/.test(head[2])) {
        const note = {text:line,offset};
        headers.push(note);
        if (subject && head[2]) subjects.push(note);
        if (/^to$/i.test(head[1])) recipients.push(...head[2].split(recipientsSeparator));
        envelope = !blank.test(after);
        continue;
      }
    }
    start = Math.min(start,m.index);
    envelope = false;
    const hello = salutation(line,blank.test(after));
    if (!hello) {
      // A banner can precede an address. Leave its words in the
      // layout reader and stop looking once the body has begun.
      if (blank.test(after) && !/[.!?]$/.test(line) && !/[\p{Sc}%]/u.test(line)) continue;
      break;
    }
    // Next to a claim, a capitalized word followed by a comma can
    // introduce a qualifier. Only a separate address resolves by shape.
    const separate = hello.length===line.length && blank.test(after);
    if (!hello.recipients.every(name=>identified(name,separate))) {
      subjects.push({text:line.slice(0,hello.length).replace(/,$/,""),offset});
    }
    recipients.push(...hello.recipients);
    organization = hello.organization;
    // Mask only the greeting. Any banners above it, and an inline
    // claim after it, keep their original positions.
    text = text.slice(0,offset)+" ".repeat(hello.length)+text.slice(offset+hello.length);
    break;
  }
  const other = recipients.map(recipient).find(n=>rival(n) || organization && n.includes("&") && !selected.has(key(n)));
  const subject = named(own);
  return {text,start,headers,subjects,conflict:(s:string)=>other && reference.test(s) && !subject.test(s) ? other : undefined};
}
