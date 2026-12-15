// A frame can be removed only in full, outside the claim. Keep all text
// between amounts, dates, metric modifiers and links in the core grammar.
// Recognized frames become quotes. Unrecognized text either stays for the
// core to read in full or vetoes the sentence. No vocabulary fallback.
import { aliases, fiscalYearToken, measures, trailingYear, type Clause } from "./draft-grammar.ts";
import { capitals, documentName, named, personName, startsWithVerb, words } from "./draft-words.ts";
import { known } from "./draft-mail.ts";
import type { Company } from "./model.ts";

// Cambridge English Grammar Today: Prepositions (uses), Conditionals,
// Although or though?, Negation, Negative adverbs. Unlisted forms also
// fail by default. Only complete document / audience / meeting phrases
// and fixed discourse particles can override a prepositional start.
const preposition = words("^(?:about|beside|near|to|above|between|of|towards?|across|beyond|off|under|after|by|on|underneath|against|despite|onto|unlike|along|down|opposite|until|among|during|out|up|around|except|outside|upon|as|for|over|via|at|from|past|with|before|in|round|within|behind|inside|since|without|below|into|than|beneath|like|through|per)");
const conditional = words("^(?:if|unless|whether|should|were|had|assuming|supposing|provided|providing|absent|although|though|even if|even though|as long as|so long as|in case|on condition|despite|in spite of|whereas|while|notwithstanding)");
const denial = words("no|not|never|none|neither|nor|nobody|nothing|nowhere|hardly|little|only|scarcely|seldom|rarely|wrong|incorrect|false|untrue|contrary|\\p{L}+n['’]t");
const discourse = /^(?:so|ok(?:ay)?|well|right|anyway|btw|fyi|fwiw|heads up|also|for context|for reference|for what it['’]s worth|by the way|wow|oh)(?=[,;: ]|$)/i;
const interjection = /^(?:thanks(?: again)?|congrats|congratulations|(?:good|great) news|(?:(?:a|the) )?(?:quick|short|brief) (?:note|recap|reminder|update|summary|version)|fun fact|worth noting|one more thing)$/i;
const evaluation = /^(?:(?:i\.e\.|which is|that(?:['’]s| is)|it(?:['’]s| is)) )?(?:(?:a |an )?(?:record|nice|great|good|solid|strong|huge|impressive|wild|remarkable|excellent|amazing|decent|tough|big)(?: year| work| result)?)$/i;
const document = "(?:(?:the|your|their|our|its) )?(?:latest )?(?:(?:U[.]S[.]|SEC) )?(?:10-K|20-F|40-F|annual report|(?:annual )?filing|report|EDGAR)";
const attributed = new RegExp("^(?:(?:per|as per|from|in|according to|as of|source:?) "+document+"|as (?:reported|filed))$","i");
const observation = "(?:(?:I|we) )?(?:just )?(?:saw|see|read|noticed|found|checked|confirmed|can confirm)|(?:I['’]m|we['’]re) (?:seeing|looking at)";
const reading = new RegExp("^(?:(?:"+observation+")(?: (?:in|from) "+document+")?|"+document+" (?:shows|states|reports|lists))(?: that)?(?=[ ,;:]|$)","i");
export const meeting = /^(?:for|before|after|at|in|during|from) (?:(?:a|the|our|your|my|this|next|tomorrow['’]s|\w+day['’]s) ){0,2}(?:(?:daily|weekly|monthly|quarterly|annual) )?(?:call|meeting|chat|sync|discussion|review|workshop|presentation|visit|conversation|conference|demo|session|briefing|qbr)$/i;
const audience = /^(?:for|to) (?:you|us|(?:(?:the|your|our) )?(?:purchasing|procurement|sales|finance|engineering|team|board|directors|investors|shareholders|management|executives|audience|reader|CEO|CFO|COO|CTO))$/i;
const metric = words([...measures.keys()].join("|"),"gi");
// A discourse noun can be introduced by a determiner, a length adjective,
// or a presentative. Its only complements are a recipient or a speech act.
const topic = /^(?:(?:here(?:['’]s| is| are)|one more|another|quick|brief|short) )?(?:(?:a|the|one|this|another|the other) )?(?:details?|corrections?|reminders?|updates?|notes?|points?|data points?|numbers?|figures?|things?|one|something)(?: (?:more|to (?:remember|share|mention|add|flag)|I (?:saw|found|noticed|checked)))?$/i;
const attention = /^(?:(?:just|also) )?(?:(?:flagging|sharing|highlighting|noting) (?:this|that|one|these)|(?:forgot|missed) (?:one|this|that))$/i;
const reaction = /^(?:(?:which|this|that|it) (?:caught (?:my|our|your) (?:eye|attention)|stood out|(?:surprised|impressed|amazed|struck) (?:me|us))|(?:good|great|nice|interesting|impressive) to (?:know|see|hear|read)|(?:quite|what) (?:a|an) (?:year|result|performance)|worth (?:a |an )?(?:look|chat|discussion|mention|noting|sharing))$/i;
const presentative = /^(?:(?:here|this|that|it)(?: is| was|['’]s)|(?:here|these|those) (?:are|were))$/i;
const boundary = /[,;:](?: +|$)| +[–—-] +/;
const parenthesis = /^\(([^()]+)\)(?:[,;:]? +|$)/;
const endAside = /(?:^| +)\(([^()]+)\)$|(?:^| )[–—-] +|[,;:] +(?!\d{4}\b)|(?:^| )and (?=that(?:['’]s| is) )/i;

export function strictStart(text:string) {
  return denial.test(text) || conditional.test(text) || preposition.test(text) ||
    /^\p{L}+(?:ly|ing|ed)(?![\p{L}\p{M}\p{N}])/iu.test(text);
}

export function neutral(text:string,tail:boolean,company:Company) {
  const s=text.replace(/[!?]$/,"");
  if (attributed.test(s) || audience.test(s) || meeting.test(s) || s.replace(discourse,"")==="") return true;
  if (tail && s!==s.toLowerCase() && known(s)) return false;
  if (!tail && topic.test(s)) return true;
  if (strictStart(s)) return false;
  if (interjection.test(s) || reaction.test(s)) return true;
  if (tail) return evaluation.test(s);
  const recipient = s.search(/ for /i);
  if (recipient>0 && audience.test(s.slice(recipient+1))) return topic.test(s.slice(0,recipient));
  return aliases(company).includes(s.toLowerCase()) || personName(s) ||
    attention.test(s) || s.replace(reading,"")==="" || /^notes? /i.test(s) && meeting.test(s.replace(/^notes? /i,""));
}

// Keep direction and comparison predicates in the existing move grammar.
// Parentheses surrounding a date are part of the claim, not an aside.
export function surround(clauses:Clause[], company:Company, directions:RegExp, quotes:string[]) {
  const first=clauses[0], last=clauses.at(-1)!;
  const protectedText=(s:string)=>s.search(fiscalYearToken)>=0 || s.search(metric)>=0 || s.search(directions)>=0;
  const names=aliases(company).filter(n=>n.includes(","));
  while (first.left) {
    const left=first.left;
    // Only a complete amount-first claim can have a demonstrative subject.
    if (presentative.test(left) && /^(?:in|of) /i.test(first.right)) {
      quotes.push(left);
      first.left="";
      break;
    }
    const marker=left.match(discourse) ?? left.match(/^p\.?s\.?(?= |:|$)/i);
    const frame=marker ?? left.match(reading) ?? left.match(/^(?:congrats on|congratulations on|please discuss the)(?= )/i);
    if (frame) {
      const connect=left.slice(frame[0].length).match(/^[,:;] *(?:and )?|^ +[—–-] +/i)?.[0] ?? "";
      quotes.push(frame[0]+(/and /i.test(connect) ? connect.trimEnd() : ""));
      first.left=left.slice(frame[0].length+connect.length).trim();
      continue;
    }
    const paren=left.match(parenthesis), split=left.match(boundary);
    if (!paren && (!split?.index || names.some(n=>left.toLowerCase().startsWith(n)))) break;
    const words=paren?.[1] ?? left.slice(0,split!.index);
    if (protectedText(words)) break;
    if (!neutral(words,false,company)) return words;
    quotes.push(words);
    first.left=left.slice(paren ? paren[0].length : split!.index!+split![0].length);
  }
  while (last.right) {
    const aside=last.right.match(endAside);
    if (!aside) break;
    const words=aside[1] ?? last.right.slice(aside.index!+aside[0].length);
    if (protectedText(words)) break;
    if (!neutral(words,true,company)) return words;
    quotes.push(aside[0].trim()==="and" ? "and "+words : words);
    last.right=last.right.slice(0,aside.index).trim().replace(trailingYear,"in $1");
  }
}

// Third-person subjects need an unambiguous antecedent. A capitalized
// name with no SEC match can still be an organization. Disregard issuer
// aliases, dates, metric nouns and ordinary grammatical sentence starts.
export function priorName(text:string,company:Company) {
  const rest=text.replace(named(aliases(company),"gi")," ").replace(documentName," ")
    .replace(fiscalYearToken," ").replace(metric," ");
  for (const m of rest.matchAll(capitals)) {
    if (/(?:^|[.!?])\s*$/.test(rest.slice(0,m.index))) {
      if (/^(?:I|We|They|You|Our|My|Your|Their|It|A|An|The|This|That|These|Those|In|For|As|On|At|From|To|Per)$/i.test(m[0])) continue;
      if (!known(m[0]) && startsWithVerb(rest.slice(m.index).split(/[.!?]/,1)[0])) continue;
    }
    return m[0];
  }
}
