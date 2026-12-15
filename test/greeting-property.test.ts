import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { mailBody } from "../src/draft-mail.ts";
import { accounting } from "../src/draft-spans.ts";
import { account, drafts } from "./draft-fixtures.ts";

const claim = "FY2025 revenue was $12.39B.";
const words = /[\p{L}\p{M}\p{N}]+(?:[.'’-][\p{L}\p{M}\p{N}]+)*\.?/gu;
const intro = /^(?:(?:good\s+)?(?:morning|afternoon|evening)|hi|hello|hey|dear|hola|greetings)\b[,\s]*/iu;

function* inputs() {
  yield* drafts();
  const company = account("CLS");
  const forms = ["", "Hi ", "Hello ", "Hey ", "Dear ", "Hola ", "Greetings, ",
    "Morning ", "Good morning ", "Afternoon ", "Good afternoon ", "Evening ", "Good evening "];
  const recipients = ["Dana","Sam","Anne-Marie","José","Dana Sam","Dana, Sam","Dana and Sam",
    "Dana & Sam","Dana or Sam","Dana and team","Dana and Celestica team","all","team","everyone",
    "folks","CLS","Celestica","Celestica Inc.","Celestica team","Dr. Dana","Dana Smith"];
  let i = 0;
  for (const form of forms) for (const who of recipients) for (const end of [","," -","–"," —"]) {
    const opening = form+who+end;
    const gap = ["\n", "\n\n", "\r\n", "\u2028"][i%4];
    yield {company,id:"generated/"+(++i),text:opening+gap+claim};
  }
}

// Discover accepted first body lines from the reader, independently of
// the spelling or size of the current name list. Keep the entire original
// draft, including its envelope, reply marks, indent and physical breaks.
it("quotes the whole greeting when any recipient token is invented",()=>{
  const trials = {fixtures:0,generated:0,replacements:0,insertions:0};
  const failures = {replacements:0,insertions:0};
  const examples:string[] = [];
  for (const {company,text,id} of inputs()) {
    const mail = mailBody(accounting(text).text,company);
    const opening = mail.neutral.find(n=>n.offset===mail.start && /[,–—-]$/.test(n.text));
    if (!opening || mail.text.slice(opening.offset,opening.offset+opening.text.length).trim()) continue;
    const line = opening.text;
    const start = line.match(intro)?.[0].length ?? 0;
    const end = line.trimEnd().length-1;
    const tokens = [...line.slice(start,end).matchAll(words)].filter(m=>!/^(and|or)$/i.test(m[0]));
    expect(tokens.length,id).toBeGreaterThan(0);
    trials[id.startsWith("generated/") ? "generated" : "fixtures"]++;
    const before = text.slice(0,opening.offset), after = text.slice(opening.offset+line.length);
    function probe(kind:"replacements"|"insertions", changed:string) {
      trials[kind]++;
      const r = checkDraft(before+changed+after,company);
      const quoted = r.unread.some(n=>n.offset===before.length && n.text===changed);
      const green = r.figures.some(f=>f.status==="same" && (!r.summary.unread || f.description.includes("Same as filing")));
      if (quoted && !green) return;
      failures[kind]++;
      if (examples.length<5) examples.push(id+" "+changed);
    }
    for (const token of tokens) {
      const at = start+token.index;
      probe("replacements",line.slice(0,at)+"Zorblat"+line.slice(at+token[0].length));
      probe("insertions",line.slice(0,at)+"Zorblat "+line.slice(at));
    }
    const suffix = line.slice(0,end).trimEnd().length;
    for (const extra of [" Zorblat",", Zorblat Quendry"]) {
      probe("insertions",line.slice(0,suffix)+extra+line.slice(suffix));
    }
  }
  console.log({trials,failures});
  expect(trials.fixtures).toBeGreaterThan(0);
  expect(trials.generated).toBeGreaterThan(0);
  expect(examples).toEqual([]);
},600_000);
