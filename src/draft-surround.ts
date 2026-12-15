import { aliases, fiscalYearToken, measures, trailingYear } from "./draft-grammar.ts";
import { capitals, documentName, named, words } from "./draft-words.ts";
import { known } from "./draft-mail.ts";
import type { Company } from "./model.ts";

const thanks = /^(?:many thanks|thanks|thank you)(?: again)?$/i;
const closing = /^(?:cheers|best|sincerely|(?:kind |warm |best )?regards|thanks|thank you)$/i;
const signature = /^[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*(?: +[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*){0,2}$/u;
const source = /^(?:per|as per|from|in|according to|source:?) (?:(?:the|your) )?(?:10-K|annual report|(?:annual )?filing)$/i;
export function neutral(text: string) {
  const s = text.trim().replace(/[.,:!?]+$/,"").replace(/\s+/g," ");
  const [bye,name,...rest] = s.split(/, */);
  return thanks.test(s) || source.test(s) || (closing.test(bye) && !rest.length && (!name || signature.test(name)));
}

const metric = words([...measures.keys()].join("|"),"gi");
const subject = words("you|your|they|their|the company");
const period = /\b(?:(?:last|this|next|prior|previous) (?:fiscal )?year|Q[1-4]|[1-4]Q)\b/i;
const approximation = /^(?:about|approximately|approx\.|roughly|around|~)$/i;
const boundary = /[,;:](?:\s+|$)|(?:^|\s+)[–—-]\s+/g;

// Cut only outside the complete measure, link, dates and amounts. The
// core reader still owns the gaps between figures and all comparison ends.
// Work on the original substrings before prepare() collapses whitespace.
export function surround(parts: string[], company: Company, directions: RegExp) {
  const unread: string[] = [];
  const add = (s:string) => { if (s.trim() && !neutral(s)) unread.push(s.trim()); };
  const anchored = (s:string) => s.search(metric)>=0 || s.search(fiscalYearToken)>=0 || period.test(s);
  const names = aliases(company);
  const issuer = named(names);
  let left = parts[0].trim();
  while (left) {
    const paren = left.match(/^\(([^()]+)\)[,:;]?\s*/);
    if (paren && !anchored(paren[1])) {
      add(paren[1]);
      left = left.slice(paren[0].length);
      continue;
    }
    const split = left.matchAll(boundary).next().value;
    if (!split || anchored(left.slice(0,split.index).replaceAll("_"," ")) ||
        /^,\s+(?:inc|ltd|co|corp)\b/i.test(left.slice(split.index)) || names.some(n=>n.includes(",") && left.toLowerCase().startsWith(n))) break;
    add(left.slice(0,split.index));
    left = left.slice(split.index+split[0].length);
  }
  // Without punctuation keep the subject, fiscal label and all words
  // attached to the measure. A complement can also precede an amount.
  const complement = left.match(/\bthat(?:['’]s)?(?:\s+|$)/i) ?? left.match(/^p\.s\.\s+/i);
  const starts = [left.search(issuer),left.search(subject),left.search(fiscalYearToken),
    complement ? complement.index!+complement[0].length : -1].filter(i=>i>=0);
  const at = Math.min(...starts);
  if (at > 0 && at <= left.length && (at===left.length || /\s/.test(left[at-1]))) {
    const prefix = left.slice(0,at).trimEnd();
    const preposition = prefix.match(/(?:^|\s)(?:in|for|at the end of)$/i);
    const intro = prefix.slice(0,preposition?.index);
    const address = known(intro) || intro.split(/\s+/).some(known) || /^[\p{Lu}\p{Lt}][\p{L}\p{M}.'’-]*(?: +[\p{Lu}\p{Lt}][\p{L}\p{M}.'’-]*)+$/u.test(intro);
    if (intro && !anchored(intro) && !approximation.test(intro) &&
        (complement || !/['’]s$/.test(intro) &&
          (subject.test(left.slice(at)) || issuer.test(left.slice(at)) || !address && !intro.endsWith(".")))) {
      add(intro);
      left = left.slice(intro.length).trimStart();
    }
  }
  parts[0] = left.replace(/\(([^()]+)\)/g,(match,words:string)=>{
    if (anchored(words) || words.search(directions)>=0) return match;
    add(words);
    return " ";
  });
  let tail = parts.at(-1)!.trim();
  const suffixes: string[] = [];
  while (tail && !trailingYear.test(tail)) {
    const aside = tail.match(/(?:^|\s+)\(([^()]+)\)$/) ?? [...tail.matchAll(/[,;:]\s+|(?:^|\s+)[–—-]\s+|(?:^|\s+)and\s+/gi)].at(-1);
    if (!aside) break;
    const join = /^and$/i.test(aside[0].trim());
    if (join && parts.some(p=>p.search(directions)>=0)) break;
    const suffix = aside[1] ?? tail.slice(aside.index!+(join ? 0 : aside[0].length));
    if (anchored(suffix) || suffix.search(directions)>=0 || /^\d{4}\b/.test(suffix)) break;
    suffixes.unshift(suffix);
    tail = tail.slice(0,aside.index).trim();
  }
  suffixes.forEach(add);
  parts[parts.length-1] = tail;
  return unread;
}

// A third-person claim cannot take the selected company for granted
// after a possible competing name in the same paragraph.
export function priorName(text:string,company:Company) {
  const rest=text.replace(named(aliases(company),"gi")," ").replace(documentName," ")
    .replace(fiscalYearToken," ").replace(metric," ");
  for (const m of rest.matchAll(capitals)) {
    if (/(?:^|[.!?])\s*$/.test(rest.slice(0,m.index)) &&
        (/^\s+(?:the|your|our|my|an?)\b/i.test(rest.slice(m.index+m[0].length)) ||
        /^(?:I|We|They|You|Our|My|Your|Their|It|A|An|The|This|That|These|Those|In|For|As|On|At|From|To|Per)$/i.test(m[0]))) continue;
    return m[0];
  }
}
