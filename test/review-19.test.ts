import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account } from "./draft-fixtures.ts";
import review from "./fixtures/review-19.json" with {type:"json"};
import qualifiers from "./qualifiers-19.json" with {type:"json"};
import appendixC from "./qualifiers-18.json" with {type:"json"};

// C replays the same 72 drafts. Keep the original oracle for those rows.
// The review labels controls X too. A banner before an address is in scope.
const required = new Map(Object.entries({...qualifiers,...appendixC}));
const outside = /^(?:H-(?:top-blank-[012348]|env-from-qual)|Q-gap-quoted|S-sig-sep-qual|B-deep-dedent|T-(?:blank-1[34]|title-after)|P-ps-nopointer|C-(?:src-the|sib-[01]|disc-\d)|C2-ps-nopointer)$/;
const unsupported = /^(?:Q-gt-in-text|Gr-sanmina-your|P-ps-colon|C-(?:between2?|nel|ff)|C2-tbl-pipe-hdr)$/;
const cases = review.drafts as [string,string,string,[string,string][]][];
it.each(cases)("review 19 %s", (id,ticker,text,labels)=>{
  const {figures} = checkDraft(text,account(ticker));
  for (const [i,[truth,raw]] of labels.entries()) {
    const row = figures[i];
    expect(row.raw.replaceAll("\u00a0"," ")).toBe(raw);
    if (truth==="T") expect(row.status).not.toBe("different");
    if (truth==="W") expect(row.status).not.toBe("same");
    if (/^(?:ST-|I-|P-(?:ind|st)-)/.test(id)) expect(row.status).toBe("same");
    if (truth!=="X" || outside.test(id)) continue;
    if (!row.cell && unsupported.test(id)) continue;
    expect(row.status).toBe("same");
    const phrases = required.get(id);
    expect(phrases?.length).toBeGreaterThan(0);
    for (const phrase of phrases!) expect(row.unread?.join("\n")).toContain(phrase);
  }
});

const claim = "FY25 revenue was $12.39B.";
const read = (text:string)=>checkDraft(text,account("CLS")).figures;

it.each(["Priya,","Priya -","Hi Priya and Wei,","Hi Dana, Sam,","Hello Priya & Wei,",
  "Hi Priya and team,","Dear Sir or Madam,","Hi Mr. Wei Zhang,","Hello Dr. María José García,",
  "Hi Nguyễn Văn An,","Priya and Wei,","Hi Dana and Celestica team,"])(
  "accounts for each recipient of %s and keeps the banner", greeting=>{
    expect(read(greeting+"\n\n"+claim)[0].unread).toBeUndefined();
    expect(read("ZORBLAT QUENDRY\n\n"+greeting+"\n\n"+claim)[0].unread).toEqual(["ZORBLAT QUENDRY"]);
  });

it.each(["Hi Priya and Jabil,","Hello Jabil & Wei,","Hi Dana, Jabil,","Hi Jabil and team,"])(
  "checks each recipient against the issuer directory in %s", greeting=>{
    expect(read(greeting+"\n\n"+claim)[0].unread?.join(" ")).toContain("Jabil");
  });

it("keeps titles across date changes and uses the closest date for an undated figure",()=>{
  const rows = read("# Jabil\n\nFY24:\n\n- Revenue $9.65B\n\n## FY25\n\n- Revenue $12.39B");
  expect(rows.map(r=>[r.fiscalYear,r.unread])).toEqual([[2024,["# Jabil"]],[2025,["# Jabil","FY24:"]]]);
});

it("keeps the lead-in and relative child indent inside a quoted list",()=>{
  const rows=read("> \tJabil FY2025 at a glance:\n> \t- Revenue $12.39 billion\n> \t  - Asia only\n> \t- Net income $832.5 million");
  expect(rows.map(r=>[r.fiscalYear,r.unread])).toEqual([
    [2025,["Asia only","Jabil FY2025 at a glance:"]],[2025,["Jabil FY2025 at a glance:"]]
  ]);
  for (const row of rows) expect(row.description).not.toContain("No year");
});

it("quotes a subject containing a meeting time without treating the time as a figure",()=>{
  const subject = "Subject: 20 minutes next week?";
  expect(read(subject)).toEqual([]);
  expect(read(subject+"\n\n"+claim)).toMatchObject([{status:"same",unread:[subject]}]);
  for (const value of ["$20","€20","20 million","20%","Revenue 20"]) {
    expect(read("Subject: "+value)).toMatchObject([{status:"no_cell"}]);
  }
});
