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

// Keep the historical recipient list intact. Look up individual tokens
// only, so a full-name entry can never authorize a surname.
const personalNames = new Set([
  "dana","sam","lee","maya","john smith","anne-marie","o’neil","josé","zoe","ali",
  "jo","samir","priya","mei","lisa chen","rose","pat",
]);
const role = /^(?:team|all|everyone|folks)$/i;
export const header = /^(subject|to|from|re):\s*(.*)$/i;
const greeting = /^(?:hi|hello|hey|dear|hola|greetings|(?:good\s+)?(?:morning|afternoon|evening))(?=$|[,\s])[,\t ]*/i;
const nameToken = /^[\p{Lu}\p{Lt}][\p{L}\p{M}’'.-]*$/u;
const separator = new RegExp("\\s*(?:,|&|"+words("and|or").source+")\\s*","iu");
const reference = words("you|your|their|they|the company");
const closing = /^(?:cheers|best|sincerely|(?:kind |warm |best )?regards|thanks|thank you)[,.!]?$/i;
export const known = (s:string) => names.has(key(s)) || tickers.has(s);
const displayName = (tokens:string[]) => tokens.length>=1 && tokens.length<=2 &&
  tokens.every(t=>nameToken.test(t) && !role.test(t) && !/[’']s$/i.test(t));

// Masking is only for parsing the financial sentence. An unrecognized
// address still occupies its original range in the whole-draft accounting.
export function mailBody(text:string, company:Company) {
  const lines:Note[]=[];
  for (const m of text.matchAll(/[^\r\n\u2028\u2029]+/g)) {
    const line=m[0].trim();
    if (line) lines.push({text:line,offset:m.index+m[0].indexOf(line)});
  }
  const own=aliases(company);
  const selected=new Set([...own.map(key),brand(company.legalName)]);
  const rival=(s:string)=>known(s) && !selected.has(key(s));
  const subject=named(own);
  const headers:Note[]=[], neutral:Note[]=[];
  let other:string|undefined, prefix:Note|undefined;
  function recipient(raw:string, resolve:boolean, envelope:boolean) {
    const who=raw.trim().replace(/\s+/g," ");
    if (role.test(who)) return true;
    const issuer=who.replace(/^the |\s+team$/gi,"");
    if (selected.has(key(issuer))) return true;
    const tokens=who.split(" ");
    if (resolve && (rival(issuer) || /\S +& +\S.* +team$/i.test(who))) other ??= issuer;
    if (rival(issuer) || tokens.some(rival)) return false;
    if (!envelope) return tokens.length<=2 && tokens.every(t=>personalNames.has(t.toLowerCase()));
    if (title.test(tokens[0]) && tokens.length>1) tokens.shift();
    return displayName(tokens);
  }
  function address(value:string,resolve:boolean,envelope=false) {
    const parts=known(value) || /\S +& +\S.* +team$/i.test(value) ? [value] : value.split(separator);
    return parts.map(part=>recipient(part,resolve,envelope)).every(Boolean);
  }
  const gap=(a:Note,b:Note)=>/(?:\r\n|[\r\n\u2028\u2029])[ \t]*(?:\r\n|[\r\n\u2028\u2029])/.test(
    text.slice(a.offset+a.text.length,b.offset).replaceAll("\r\n","\n"));
  for (const line of lines) {
    const head=line.text.match(header);
    if (!head || headers.length && gap(headers.at(-1)!,line)) break;
    headers.push(line);
    // An envelope address is an email or a recipient. Treat prose
    // introduced by "From:" or "To:" as unread, even at the top.
    if (!head[2] || /^(to|from)$/i.test(head[1]) && (
        /^(?:[^<>]*<[^<>\s]+@[^<>\s]+>|[^<>\s]+@[^<>\s]+)$/.test(head[2]) ||
        /:\s/.test(line.text) && address(head[2].replace(/,$/,""),/^to$/i.test(head[1]),true))) neutral.push(line);
  }
  const first=lines[headers.length], next=lines[headers.length+1], last=lines.at(-1), before=lines.at(-2);
  if (first && last) {
    if (closing.test(last.text)) neutral.push(last);
    else if (before && closing.test(before.text) && !gap(before,last) &&
        displayName(last.text.split(/\s+/)) && !last.text.split(/\s+/).some(rival)) neutral.push(before,last);
    const line=first.text;
    const hello=line.match(greeting)?.[0] ?? "";
    const rest=line.slice(hello.length);
    const inline=rest.search(/,\s+(?=[^,]*\d|(?:you|your|I|according|per)\b)/i);
    const to=(inline<0 ? rest : rest.slice(0,inline)).replace(/[,!.–—-]$/,"").trim();
    const signed=/[,–—-]$/.test(line);
    const explicit=!!hello || title.test(to.split(" ")[0]) || role.test(to);
    if (to && !closing.test(line) && (explicit || signed)) {
      const recognized=address(to,explicit || !!next && gap(first,next));
      // A physical line is the entire address. Keep an unknown greeting
      // out of the number grammar but leave it in the draft for quoting.
      if (signed && inline<0 && !/[\d\p{Sc}%]/u.test(line)) {
        if (recognized && !neutral.includes(first)) neutral.push(first);
        text=text.slice(0,first.offset)+" ".repeat(line.length)+text.slice(first.offset+line.length);
      }
      // Inline forms can identify the issuer, but cannot be neutral.
      if (inline>=0 && explicit) {
        const n=hello.length+inline+1;
        prefix={text:line.slice(0,n),offset:first.offset};
        text=text.slice(0,first.offset)+" ".repeat(n)+text.slice(first.offset+n);
      }
    }
  }
  const start=first?.offset ?? text.length;
  return {text,start,headers,neutral,prefix,conflict:(s:string)=>other && reference.test(s) && !subject.test(s) ? other : undefined};
}
