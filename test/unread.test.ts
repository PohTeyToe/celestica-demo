import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account, drafts } from "./draft-fixtures.ts";
import ledger from "./round-22.json" with {type: "json"};
import current from "./round-24.json" with {type: "json"};
import changes from "./round-23.json" with {type: "json"};

// Left of > is the 6b97dc4 editor. Right is the new contract. S/D are
// plain comparisons, M/d have unread text, N has no cell, - has no rows.
// Positions are 1-based, with b denoting the second member of a pair.
it("preserves every comparison and records the new labels beside the original ones",()=>{
  const labels = new Map<string,string>();
  // Each later ledger adds one frozen set and records every change
  // against the preceding labels. Older expectations remain intact.
  for (const round of [ledger,changes,current]) for (const [set,entries] of Object.entries(round)) {
    for (const [change,positions] of Object.entries<string>(entries)) {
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
        if (round===ledger || set===(round===changes ? "review-18" : "review-19")) expect(labels.has(id),id).toBe(false);
        else expect(labels.get(id),id).toBe(before);
        labels.set(id,after);
      }
    }
  }
  for (const {id,text,company} of drafts()) {
    const {figures:rows,nearby} = checkDraft(text,company);
    let end = 0;
    for (const note of nearby) {
      expect(note.offset,id).toBeGreaterThanOrEqual(end);
      end = note.offset+note.text.length;
      expect(text.slice(note.offset,end),id).toBe(note.text);
      expect(rows.some(r=>r.unread?.includes(note.text)),id).toBe(true);
    }
    for (const row of rows) for (const quote of row.unread ?? []) {
      expect(row.description.includes('"'+quote+'"') ||
        row.description.includes("Unread text nearby, listed above.") && nearby.some(n=>n.text===quote),id).toBe(true);
    }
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
  expect(row.description).toContain("Number differs, filing says $12.39B. Unread text nearby, listed above.");
  expect(row.description).not.toContain(long);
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
  const draft = "Please find my notes.\n\n"+claim+".\n\nAre you available?\n\nBest,\nDev";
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

it.each(["Subject: Tuesday","re: Jabil","SUBJECT: Thanks","Re: FY24 revenue was $4B."])(
  "shares the exact title %s across paragraphs, independently of its words", title=>{
    const draft = "  "+title+"  \r\nFrom: Both figures\r\nTo: Team\r\n\r\nYour "+claim+".\r\n\r\nFY25 net income was $929M.";
    const {figures,nearby,summary} = check(draft);
    expect(nearby).toEqual([{text:title,offset:2}]);
    if (title.includes("$")) expect(figures.shift()).toMatchObject({raw:"$4B",status:"no_cell"});
    expect(figures.map(r=>r.unread)).toEqual([[title],[title]]);
    expect(summary).toMatchObject({same:1,different:1,unread:2});
    for (const r of figures) {
      expect(r.description).toContain("Unread text nearby, listed above.");
      expect(r.description).not.toContain(title);
    }
  });

it("leaves empty titles and address headers out of the quotes",()=>{
  const headers = "Subject:  \nRe:\t\nTo: Team\nFrom: These figures";
  expect(check(headers+"\n\n"+claim)).toEqual(check(" ".repeat(headers.length+2)+claim));
  expect(check("Subject: FY25 revenue was $2B.")).toMatchObject({figures:[{raw:"$2B",status:"no_cell"}],nearby:[]});
});

it("puts shared quotes in document order and keeps the row's own quote inline",()=>{
  const text = "Subject: Team\n\n## Plan\nFor review:\n- In Ontario, "+claim+". One plant only.\n- FY25 net income was $832.5M.\n\nThese are estimates.";
  const {nearby,figures:[first,second]} = check(text);
  expect(nearby.map(n=>n.text)).toEqual(["Subject: Team","## Plan","For review:","One plant only","These are estimates"]);
  expect(first.description).toContain('Number matches the filing ($12.39B). Not read: "In Ontario". Unread text nearby, listed above.');
  expect(first.unread).toEqual(["In Ontario","One plant only","These are estimates","Subject: Team","## Plan","For review:"]);
  expect(second.unread).toEqual(["These are estimates","Subject: Team","## Plan","For review:"]);
});

it("retains source offsets for identical words before, inside and after a second claim",()=>{
  const text = "FY25 net income was $832.5M. (Ohio) FY25 revenue (Ohio) was $12.39B, Ohio, Ohio.";
  const {nearby,figures} = check(text);
  expect(nearby).toEqual(Array.from(text.matchAll(/Ohio/g),m=>({text:m[0],offset:m.index})));
  expect(figures[0].description).not.toContain("Ohio");
  expect(figures[1].description).toContain('Not read: "Ohio", "Ohio", "Ohio", "Ohio"');
});
