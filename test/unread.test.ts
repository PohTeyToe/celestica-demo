import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account, drafts } from "./draft-fixtures.ts";
import greetings from "./round-25b.json" with {type:"json"};
import whole from "./round-25.json" with {type:"json"};
import ledger from "./round-22.json" with {type: "json"};
import current from "./round-24.json" with {type: "json"};
import changes from "./round-23.json" with {type: "json"};

// Left of > is the 6b97dc4 editor. Right is the new contract. S/D are
// plain comparisons, M/d have unread text, N has no cell, - has no rows.
// Positions are 1-based, with b denoting the second member of a pair.
it("preserves every comparison and records the new labels beside the original ones",()=>{
  const labels = new Map<string,string>();
  // A ledger can introduce a frozen set or update earlier readings.
  // Later changes must agree with the previous result on the left.
  const rounds = [[ledger,null],[changes,"review-18"],[current,"review-19"],
    [whole,"review-20"],[greetings,undefined]] as const;
  for (const [round,added] of rounds) for (const [set,entries] of Object.entries(round)) {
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
        if (added===null || set===added) expect(labels.has(id),id).toBe(false);
        else expect(labels.get(id),id).toBe(before);
        labels.set(id,after);
      }
    }
  }
  for (const {id,text,company} of drafts()) {
    const {figures:rows,unread,summary} = checkDraft(text,company);
    let end = 0;
    for (const note of unread) {
      expect(note.offset,id).toBeGreaterThanOrEqual(end);
      end = note.offset+note.text.length;
      expect(text.slice(note.offset,end),id).toBe(note.text);
    }
    for (const row of rows) for (const quote of row.unread ?? []) {
      expect(row.description,id).toContain('"'+quote+'"');
    }
    const actual = rows.map(r=>summary.unread && r.cell ? r.status==="same" ? "M" : "d" : r.status[0].toUpperCase()).join("");
    expect(actual || "-",id+" "+text).toBe(labels.get(id));
    labels.delete(id);
  }
  expect(labels.size).toBe(0);
},30_000);

const check = (draft:string) => checkDraft(draft,account("CLS"));
const claim = "FY2025 revenue was $12.39B";

it("quotes each occurrence once, in the block or on its own row",()=>{
  const draft = "Subject: Team\n\n## Plan\nFor review:\n- In  Ontario, "+claim+". One plant only.\n- FY25 net income was $832.5M.\n\nThese are estimates.";
  const {figures:[first,second],unread,summary} = check(draft);
  expect(unread.map(n=>n.text)).toEqual(["Subject: Team","## Plan","For review:","One plant only.","These are estimates."]);
  expect(first.unread).toEqual(["In  Ontario"]);
  expect(first.description).toContain('Number matches the filing ($12.39B). Not read in this sentence: "In  Ontario"');
  expect(second.unread).toBeUndefined();
  expect(second.description).toContain("Number matches the filing ($832.5M). · ");
  expect(summary.unread).toBe(6);
});

it("retains distinct original source offsets for repeated words",()=>{
  const text = "FY25 net income was $832.5M. (Ohio) FY25 revenue (Ohio) was $12.39B, Ohio, Ohio.";
  const {spans,figures,unread} = check(text);
  expect(spans.filter(s=>s.kind==="unread").map(s=>s.start)).toEqual(Array.from(text.matchAll(/Ohio/g),m=>m.index));
  expect(unread).toEqual([]);
  expect(figures[0].description).not.toContain("Ohio");
  expect(figures[1].description).toContain('Not read in this sentence: "Ohio", "Ohio", "Ohio", "Ohio"');
});

it("keeps a wrong figure prominent with any combination of unread text",()=>{
  for (const top of ["","Agenda\n\n"]) for (const prefix of ["","In Ontario, "]) {
    const {figures:[row]}=check(top+prefix+"FY25 revenue was $11B.");
    expect(row.description.split(" · ")[0]).toBe("Different, filing says $12.39B"+
      (prefix ? '. Not read in this sentence: "In Ontario"' : ""));
  }
});

it("keeps matching year titles, including formatted dates, out of the quotes",()=>{
  const {figures,unread} = check("# Jabil\n\n**FY24**\n* Revenue: $9.65B\n* Net income: $428M\n\n## FY25\n* Revenue: $12.39B\n* Net income: $832.5M");
  expect(figures.map(r=>r.fiscalYear)).toEqual([2024,2024,2025,2025]);
  expect(unread.map(n=>n.text)).toEqual(["# Jabil"]);
  expect(check("## FY24\n- "+claim).unread.map(n=>n.text)).toEqual(["## FY24"]);
});

it.each(["per","as per","from","in","according to"])("requires an attached attribution using %s",intro=>{
  for (const owner of ["the","your"]) for (const doc of ["10-K","annual report","filing","annual filing"]) {
    const phrase=[intro,owner,doc].join(" ");
    const r=check(phrase+", "+claim+".");
    expect(r.summary).toMatchObject({unread:0,same:1});
    expect(check(phrase+". "+claim+".").unread.map(n=>n.text)).toEqual([phrase+"."]);
  }
});
it.each(["per our 10-K","in my annual report","per the revised filing","from their annual report","Thank you","Thanks again"])(
  "quotes the prefix %s", phrase=>{
    expect(check(phrase+", "+claim+".").figures[0].unread).toEqual([phrase]);
  });

it.each(["Thanks","Thank you","Many thanks","Thank you again","Thanks again","Many thanks again"])(
  "accepts %s as a whole sentence only", phrase=>{
    expect(check(claim+". "+phrase+"!").summary.unread).toBe(0);
    expect(check(claim+". "+phrase+" for the call.").unread.map(n=>n.text)).toEqual([phrase+" for the call."]);
  });
it.each(["Best,","Best,\nKai","Regards,\nKai Lee","Thank you,\nAna"])("accepts the final sign-off %s",bye=>{
  expect(check(claim+".\n"+bye).summary.unread).toBe(0);
  expect(check(bye+"\n\n"+claim+".").unread.map(n=>n.text)).toEqual(bye.split("\n"));
});
it.each(["Best, Kai","Regards,\nSam and colleagues","Cheers,\nA B C","Kind regards,\nLee\nSales"])(
  "keeps the entire unrecognized closing %s",bye=>{
    expect(check(claim+".\n\n"+bye).unread.map(n=>n.text)).toEqual(bye.split("\n"));
  });

it("quotes nonempty subjects and keeps all later header-looking lines",()=>{
  const text = "Subject: 20 minutes next week?\nFrom: Sam Lee <s@example.org>\nTo: Dana\nRe:\n\nFrom: projection\n"+claim+".\nTo: estimates";
  const report=check(text);
  expect(report.figures).toMatchObject([{status:"same"}]);
  expect(report.unread.map(n=>n.text)).toEqual(["Subject: 20 minutes next week?","From: projection","To: estimates"]);
  for (const value of ["$20","€20","20 million","20%","Revenue 20"]) {
    expect(check("Subject: "+value).figures).toMatchObject([{status:"no_cell"}]);
  }
});
