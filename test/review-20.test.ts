import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account } from "./draft-fixtures.ts";
import review from "./fixtures/review-20.json" with {type:"json"};

const cases = review.drafts as [string,string,string,[string,string,string][]][];
const normalize = (s:string)=>s.replaceAll("\u200b","").replaceAll("\u00a0"," ").trim();
it.each(cases)("review 20 %s",(id,ticker,text,labels)=>{
  const {summary,figures,unread}=checkDraft(text,account(ticker));
  const quotes=unread.map(n=>n.text);
  if (labels.length) expect(figures.length).toBe(labels.length);
  for (const [i,[truth,raw,phrase]] of labels.entries()) {
    const row=figures[i];
    expect(normalize(row.raw)).toBe(normalize(raw));
    if (truth==="T") expect(row.status).not.toBe("different");
    if (truth==="W") expect(row.status).toBe("different");
    if (truth==="X") {
      expect(normalize([...quotes,...row.unread ?? []].join("\n"))).toContain(normalize(phrase));
      expect(summary.unread).toBeGreaterThan(0);
    }
  }
  // The unlabelled probes include controls. Check the four layout
  // failures and issuer greetings against the original lines themselves.
  if (/^(?:[neu]\d|g13|gr[1-8]|y[1-4789]|y10|q\d|lead-dedent)$/.test(id)) {
    expect(summary.unread).toBeGreaterThan(0);
    for (const line of text.split("\n")) {
      const words=line.replace(/^\s*>\s*/,"").trim();
      if (!words || words.includes("$") || ["Hi Mandeep,","FY2025","Best,","Sam"].includes(words)) continue;
      expect(quotes).toContain(words);
    }
  }
});

const claim="Revenue was $12.39 billion in fiscal 2025.";
const read=(text:string)=>checkDraft(text,account("CLS"));
it.each(["Jabil, Inc.","1. Jabil","1) Jabil","- Jabil","📌 Jabil","• Jabil","→ Jabil","1. Jabil estimates"])(
  "keeps the original label %s across a second title",label=>{
    for (const date of ["","FY2025\n\n","2025\n\n"]) {
      const {figures,unread}=read("Hi Mandeep,\n\n"+label+"\n\n"+date+claim+"\n\nBest,\nSam");
      expect(figures).toMatchObject([{status:"same"}]);
      expect(unread.map(n=>n.text)).toContain(label);
    }
  });
it.each(["Dear Jabil IR,","Hi Sanmina Supply Chain,","Hi Jabil Finance,","Dear Jabil Investor Relations,",
  "Hello Jabil Procurement,","Hello Flex Procurement,","Hi Priya and Jabil,","Hi Dana, Jabil,"])(
  "quotes the whole competing address %s",line=>{
    expect(read(line+"\n\nYour FY2025 revenue was $12.39 billion.").unread.map(n=>n.text)).toContain(line);
  });
it.each(["Hi Dana,","Dana,","Hello Priya,","Hello Celestica team,","Hi team,","Hi Dana, Sam,","Hello Priya & Mei,"])(
  "accepts %s with or without a gap",line=>{
    for (const gap of ["\n","\n\n"]) expect(read(line+gap+claim).summary).toMatchObject({same:1,unread:0});
    expect(read(line+"\nHope you're well.\n\n"+claim).unread.map(n=>n.text)).toEqual(["Hope you're well."]);
  });
it.each(["Hi Ms. Okafor,","Dear Mr. Mionis,","Hi Mrs. Patel,","Dear Ms. Okafor,","Hi Ron,",
  "Dear Dr. Chen,","Hello Priya & Wei,","Dear Dr. Dana,","Hi Dana Smith,","Hi John Smith,",
  "Hi Lisa Chen,","Good morning Marcus,","Hi Dana, In Ontario,","Dear Pro Forma,"])(
  "quotes the entire unrecognized greeting %s",line=>{
    for (const gap of ["\n","\n\n"]) {
      const r=read(line+gap+claim);
      expect(r.summary).toMatchObject({same:1,unread:1});
      expect(r.unread.map(n=>n.text)).toEqual([line]);
    }
  });
it.each(["\n","\r\n","\r","\u2028","\u2029"])("ends the greeting at the first physical break %j",br=>{
  const r=read(["Hi Dana,","Sam",claim].join(br));
  expect(r.summary).toMatchObject({same:1,unread:1});
  expect(r.unread.map(n=>n.text)).toEqual(["Sam"]);
});
it.each(["\u00a0","\u200b"])("leaves indentation and reply marks out of the quote",space=>{
  const prefix=space.repeat(2)+"> ";
  const {unread}=read(prefix+"Jabil FY2025:\n"+prefix+"- Revenue $12.39 billion\n"+prefix+"- Net income $832.5 million");
  expect(unread.map(n=>n.text)).toEqual(["Jabil FY2025:"]);
});
