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

// Strip leading mail headers, one salutation and the complete sign-off.
// Recipients are name tokens, not a roster of people. An unpunctuated
// bare name needs an address cue (title, recipient, or signed message)
// to avoid consuming an unknown section heading. Only you/your without
// an explicit issuer depends on the recipients.
const header = /^(subject|to|from|re):\s*(.*)$/i;
const greeting = /^(?:hi|hello|hey|dear|hola|greetings|good (?:morning|afternoon|evening))\b[,\t ]*/i;
const closing = /^(?:thanks|thank you|(?:all the |my )?best|(?:(?:best|kind|warm) )?regards|cheers|sincerely|talk soon)(?:, *[\p{L}\p{M} ’'.-]*)?[!.]?$/iu;
const title = /^(?:mr|mrs|ms|mx|dr|prof|professor|sir|madam)\.?$/i;
const person = /^(?:[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*|team|all|everyone|folks|the)$/u;
const join = /\s*(?:,|&|\band\b|\bor\b)\s*/iu;
const known = (s:string) => names.has(key(s)) || tickers.has(s);

function salutation(line: string, addressed: boolean) {
  const word = line.match(greeting)?.[0] ?? "";
  const rest = line.slice(word.length);
  // A comma between names is not the start of an inline claim.
  const comma = rest.search(/,\s+(?=[^,]*\d|(?:you|your|I|according|per)\b)/i);
  const address = comma < 0 ? rest : rest.slice(0,comma);
  if (!word && !addressed && !/[,–—-]$/.test(address) && !title.test(address.split(/\s/)[0])) return;
  const to = address.replace(/[,!.–—-]$/,"").trim();
  const recipients = known(to) ? [to] : to.split(join);
  for (const name of recipients) {
    if (!name || known(name)) continue;
    if (/[’']s$/i.test(name) || !name.split(/\s+/).every(s=>person.test(s) || title.test(s))) return;
    if (!word && /-\p{Lu}{2,}/u.test(name)) return;
  }
  return {recipients,length:comma < 0 ? line.length : word.length+comma+1};
}

export function mailBody(text: string, company: Company) {
  const lines = Array.from(text.matchAll(/[^\r\n\u2028\u2029]+/g),m=>({
    line:m[0].trim(), offset:m.index+m[0].length-m[0].trimStart().length,
  })).filter(l=>l.line);
  const recipients: string[] = [];
  let i = 0;
  for (; i<lines.length; i++) {
    const head = lines[i].line.match(header);
    if (!head) break;
    if (/^(?:to|re)$/i.test(head[1])) recipients.push(...head[2].split(join));
  }
  const first = lines[i];
  let start = first?.offset ?? text.length, end = text.length;
  if (first) {
    const closings = lines.slice(i+1).filter(l=>closing.test(l.line));
    const addressed = recipients.some(r=>key(r) === key(first.line)) ||
      (closings.length > 0 || join.test(first.line)) && /^you(?:r)?\b/i.test(lines[i+1]?.line ?? "");
    const hello = salutation(first.line,addressed);
    if (hello) {
      recipients.push(...hello.recipients);
      start += hello.length;
    }
    // A sign-off must follow body text, which need not contain a figure.
    // A courtesy right after the salutation still precedes the body.
    end = closings.find(l=>text.slice(start,l.offset).trim())?.offset ?? end;
  }
  const own = aliases(company);
  const selected = new Set([...own.map(key),brand(company.legalName)]);
  const other = recipients.map(n=>n.trim().replace(/^the |\s+team$/gi,"")).find(n=>known(n) && !selected.has(key(n)));
  const subject = (s: string) => own.some(name=>name && new RegExp(
    "(?:^|\\s)"+name.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&")+"(?=[’'.,\\s]|$)","i"
  ).test(s));
  return {start,end,conflict:(s:string)=>other && /\byou(?:r)?\b/i.test(s) && !subject(s) ? other : undefined};
}
