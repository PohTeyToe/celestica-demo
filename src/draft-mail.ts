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

// Strip leading mail headers, one salutation and signature lines.
// Recipients are name tokens, not a roster of people. An unpunctuated
// bare name needs an address cue (title, recipient, or signed message)
// to avoid consuming an unknown section heading. Only you/your without
// an explicit issuer depends on the recipients.
const header = /^(subject|to|from|re):\s*(.*)$/i;
const greeting = /^(?:hi|hello|hey|dear|hola|greetings|good (?:morning|afternoon|evening))\b[,\t ]*/i;
const closing = /^(?:[\p{L}’'-]+(?: +[\p{L}’'-]+){0,5},|[—–-] +\p{Lu}[\p{L} .'-]*)$/u;
const contact = /(?:\+?\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g;
const postscript = /^p\.?s\.?(?:\s|[-:—–])/i;
const title = /^(?:mr|mrs|ms|mx|dr|prof|professor|sir|madam)\.?$/i;
const person = /^(?:[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*|team|all|everyone|folks|the)$/u;
const join = /\s*(?:,|&|\band\b|\bor\b)\s*/iu;
export const known = (s:string) => names.has(key(s)) || tickers.has(s);

// Match complete issuer names in context, including possessives and
// multiword names. Index the same names used for recipients, without
// treating ordinary words like "all" as ticker symbols.
const issuerTokens = /[\p{L}\p{N}][\p{L}\p{N}.,]*|&/gu;
const issuerKey = (s:string) => (s.match(issuerTokens) ?? []).map(key).join(" ");
const issuersByFirst = new Map<string,Set<string>>();
for (const name of names) {
  const label = issuerKey(name);
  const first = label.split(" ")[0];
  if (!issuersByFirst.has(first)) issuersByFirst.set(first,new Set());
  issuersByFirst.get(first)!.add(label);
}

export function otherIssuer(text:string,company:Company) {
  const tokens = Array.from(text.matchAll(issuerTokens));
  const words = tokens.map(t=>key(t[0]));
  const own = [...aliases(company),brand(company.legalName)].map(issuerKey);
  for (const [i,word] of words.entries()) {
    const candidates = issuersByFirst.get(word);
    if (!candidates) continue;
    for (const name of candidates) {
      const end = i+name.split(" ").length;
      if (words.slice(i,end).join(" ") !== name) continue;
      if (own.some(n=>n === name || n.startsWith(name+" "))) continue;
      // A short trading symbol can also be a lowercase adjective. Keep
      // exact, capitalized and possessive names, and skip modifiers.
      if (name.length<=4 && tickers.has(name.toUpperCase()) && tokens[i][0]===name &&
          /^[ ]+[a-z]/.test(text.slice(tokens[i].index+name.length))) continue;
      const last = tokens[end-1];
      return text.slice(tokens[i].index,last.index+last[0].length).replace(/[.,]$/,"");
    }
  }
}

function salutation(line: string, addressed: boolean) {
  const word = line.match(greeting)?.[0] ?? "";
  const rest = line.slice(word.length);
  // A comma between names is not the start of an inline claim.
  const comma = rest.search(/,\s+(?=[^,]*\d|(?:you|your|I|according|per)\b)/i);
  const address = comma < 0 ? rest : rest.slice(0,comma);
  if (!word && !addressed && !/[,–—-]$/.test(address) && !title.test(address.split(/\s/)[0])) return;
  const to = address.replace(/[,!.–—-]$/,"").trim();
  // An ampersand inside a named team addresses one organization.
  // A plain list of people still has independent recipients.
  const organization = /\S +& +\S.* +team$/i.test(to);
  const recipients = known(to) || organization ? [to] : to.split(join);
  for (const name of recipients) {
    if (!name || organization || known(name)) continue;
    if (/[’']s$/i.test(name) || !name.split(/\s+/).every(s=>person.test(s) || title.test(s))) return;
  }
  return {recipients,organization,length:comma < 0 ? line.length : word.length+comma+1};
}

export function mailBody(text: string, company: Company, qualified: (line:string)=>boolean, hasFigure: (s:string)=>boolean) {
  const lines = Array.from(text.matchAll(/[^\r\n\u2028\u2029]+/g),m=>({
    line:m[0].trim(), offset:m.index+m[0].length-m[0].trimStart().length,
  })).filter(l=>l.line);
  const recipients: string[] = [];
  let organization = false;
  let i = 0;
  for (; i<lines.length; i++) {
    const head = lines[i].line.match(header);
    if (!head || hasFigure(head[2])) break;
    if (/^(?:to|re)$/i.test(head[1])) recipients.push(...head[2].split(join));
  }
  const first = lines[i];
  let start = first?.offset ?? text.length;
  let body = text;
  if (first) {
    const signed = lines.slice(i+1).some(l=>closing.test(l.line));
    const addressed = recipients.some(r=>key(r) === key(first.line)) ||
      (signed || join.test(first.line)) && /^you(?:r)?\b/i.test(lines[i+1]?.line ?? "");
    const hello = salutation(first.line,addressed);
    if (hello && (greeting.test(first.line) || known(first.line.replace(/,$/,"")) || !qualified(first.line))) {
      recipients.push(...hello.recipients);
      organization = hello.organization;
      start += hello.length;
    }
    // A short comma line needs a following name. A dash carries its own.
    // Stop at a paragraph, postscript, heading or figure. White space
    // preserves source offsets for rows on either side of the signature.
    for (let j=i+1; signed && j<lines.length; j++) {
      const {line,offset} = lines[j];
      if (!closing.test(line) || hasFigure(line) || !text.slice(start,offset).trim()) continue;
      const next = lines[j+1]?.line.split(/[,|]/)[0].trim();
      if (line.endsWith(",") && (!next || !next.split(/\s+/).every(n=>person.test(n) || title.test(n)))) continue;
      let end = offset+line.length;
      while (j+1 < lines.length) {
        const candidate = lines[j+1];
        const following = lines[j+2]?.line ?? "";
        if (qualified(candidate.line) && hasFigure(following.replace(contact,"")) && !postscript.test(following)) break;
        if (/\n\s*\n/.test(text.slice(end,candidate.offset)) || postscript.test(candidate.line) ||
            /[:.!?]$/.test(candidate.line) || hasFigure(candidate.line.replace(contact,""))) break;
        end = candidate.offset + candidate.line.length;
        j++;
      }
      body = body.slice(0,offset)+" ".repeat(end-offset)+body.slice(end);
    }
  }
  const own = aliases(company);
  const selected = new Set([...own.map(key),brand(company.legalName)]);
  const other = recipients.map(n=>n.trim().replace(/^the |\s+team$/gi,"")).find(n=>(known(n) || organization && n.includes("&")) && !selected.has(key(n)));
  const subject = (s: string) => own.some(name=>name && new RegExp(
    "(?:^|\\s)"+name.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&")+"(?=[’'.,\\s]|$)","i"
  ).test(s));
  return {start,body,conflict:(s:string)=>other && /\byou(?:r)?\b/i.test(s) && !subject(s) ? other : undefined};
}
