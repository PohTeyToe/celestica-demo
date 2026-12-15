import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account, drafts } from "./draft-fixtures.ts";
import ledger from "./round-22.json" with {type: "json"};

// Left of > is the 6b97dc4 editor. Right is the new contract. S/D are
// plain comparisons, M/d have unread text, N has no cell, - has no rows.
// Positions are 1-based, with b denoting the second member of a pair.
it("preserves every comparison and records the new labels beside the original ones",()=>{
  const labels = new Map<string,string>();
  for (const [set,changes] of Object.entries(ledger)) {
    for (const [change,positions] of Object.entries(changes)) {
      const [before,after] = change.split(">");
      // Missing or extra contact numbers in old editor readings have no
      // cell. A compared number can never drop out or switch sides.
      const comparisons = (s:string) => s.replace(/[N-]/g,"").replaceAll("M","S").toUpperCase();
      let i = 0;
      const previous = comparisons(before);
      for (const status of comparisons(after)) if (status === previous[i]) i++;
      expect(i,change).toBe(previous.length);
      for (const position of positions.split(" ")) {
        const id = set+"/"+position;
        expect(labels.has(id),id).toBe(false);
        labels.set(id,after);
      }
    }
  }
  for (const {id,text,company} of drafts()) {
    const rows = checkDraft(text,company).figures;
    const actual = rows.map(r=>r.unread?.length ? r.status==="same" ? "M" : "d" : r.status[0].toUpperCase()).join("");
    expect(actual || "-",id+" "+text).toBe(labels.get(id));
    labels.delete(id);
  }
  expect(labels.size).toBe(0);
},30_000);

const check = (draft:string) => checkDraft(draft,account("CLS"));
const claim = "FY2025 revenue was $12.39B";

it("compares and quotes the original substrings, own sentence first and heading last",()=>{
  const text = "## Pipeline\nThis is preliminary. In  Ontario, "+claim+" (new site). Can you check?\n\nBoth are estimates.";
  const {figures:[row],summary} = check(text);
  expect(row.unread).toEqual(["In  Ontario","new site","This is preliminary","Can you check","Both are estimates","## Pipeline"]);
  expect(row.description).toContain('Number matches the filing ($12.39B). Not read: "In  Ontario", "new site"');
  expect(summary).toEqual({same:1,different:0,no_cell:0,unread:1,figures:1});
});

it("keeps an unread difference visible even inside a long paragraph",()=>{
  const long = "Material ".repeat(30)+"for you";
  const {figures:[row],summary} = check(long+". FY25 revenue was $11B. Thank you!");
  expect(row.status).toBe("different");
  expect(row.unread).toEqual([long]);
  expect(row.description).toContain('Number differs, filing says $12.39B. Not read: "'+long+'"');
  expect(summary.different).toBe(1);
  expect(summary.unread).toBe(1);
});

it("shares a list introduction and keeps each item's comments local",()=>{
  const rows = check("## Plan\nFrom the team:\n- "+claim+". One site only.\n- FY2025 net income was $832.5M.").figures;
  expect(rows.map(r=>r.unread)).toEqual([["One site only","## Plan","From the team:"],["## Plan","From the team:"]]);
});

it.each(["per the 10-K","in your annual report","from the filing","Thank you","Thanks again"])(
  "accounts for the whole phrase %s", phrase=>{
    expect(check(phrase+", "+claim+".").figures[0].unread).toBeUndefined();
  });
it.each(["per our 10-K","in my annual report","per the revised filing","in their annual report"])(
  "quotes a source it cannot attribute to this filer, %s", phrase=>{
    expect(check(phrase+", "+claim+".").figures[0].unread).toEqual([phrase]);
  });

it("does not carry unrelated paragraphs into the result",()=>{
  const plain = check(claim+".").figures[0];
  const draft = "Subject: Tuesday\n\nPlease find my notes.\n\n"+claim+".\n\nAre you available?\n\nBest,\nDev";
  expect(check(draft).figures[0].description).toBe(plain.description);
});

it("quotes a fiscal heading only when it disagrees with the dated row",()=>{
  const text = "## FY24\n- "+claim+".\n- Revenue was $9.65B.";
  expect(check(text).figures.map(r=>[r.fiscalYear,r.unread])).toEqual([[2025,["## FY24"]],[2024,undefined]]);
});

it("retains a heading above a complete sentence introducing the list",()=>{
  const text = "Pipeline:\nRead this carefully.\n- "+claim+".";
  expect(check(text).figures[0].unread).toEqual(["Pipeline:","Read this carefully."]);
});

it("keeps every sentence on a pointing line, and stops at the next line",()=>{
  const text = claim+".\n\nPlease review. These are preliminary. Excludes services.\nCall me soon.";
  expect(check(text).figures[0].unread).toEqual(["Please review","These are preliminary","Excludes services"]);
});
