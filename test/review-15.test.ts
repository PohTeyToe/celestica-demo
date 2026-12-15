import { unchecked } from "./expect-reading.ts";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (path:string)=>JSON.parse(readFileSync(new URL("../"+path+".json",import.meta.url),"utf8"));
const companies = new Map<string,Company>();
function rows(text:string,ticker="CLS") {
  if (!companies.has(ticker)) companies.set(ticker,read("public/snapshot/"+ticker).company);
  const {figures} = checkDraft(text,companies.get(ticker)!);
  for (const f of figures) expect(text.slice(f.start,f.end)).toBe(f.raw);
  return figures;
}

// 373 primary drafts plus the 30 follow-ups. Recorded columns are live
// (01265ab) and the review candidate (6190633), not expected results.
const cases: [string,string,string,string,[string,string,string,string][]][] = read("test/fixtures/review-15");
it.each(cases)("review 15 %s %s %s",(_,ticker,family,text,record)=>{
  const figures = rows(text,ticker);
  for (const [raw,label,live,candidate] of record) {
    if (!label) continue;
    const i = figures.findIndex(f=>f.raw===raw);
    expect(i,text).toBeGreaterThanOrEqual(0);
    const f = figures.splice(i,1)[0];
    const [truth,metric,year] = label.split(":");
    if (truth==="N") unchecked(f,text);
    else {
      const status = truth==="T" ? "same" : "different";
      if (f.cell || family.startsWith("adv/") || [live,candidate].some(s=>s==="Same" || s==="Diff")) {
        const key = f.cell?.unit==="percent" ? f.cell.label.toLowerCase().replaceAll(" ","_") : f.metric;
        expect([f.status,key,f.fiscalYear],text).toEqual([status,metric,Number(year)]);
      }
    }
  }
  expect(figures.every(f=>f.status==="no_cell")).toBe(true);
});

const fresh:[string,string][] = read("test/fixtures/context-20");
it.each(fresh)("context 20 %s %s",(group,text)=>{
  const result = rows(text);
  expect(result).toMatchObject([{status:"same"}]);
  if (group==="pointing" || !text.includes("\n\n")) unchecked(result[0],text);
});

const claim = "FY2025 revenue was $12.39B.";
it.each(["Site visit next week","Factory tour follow-up","Program review prep","Draft for your review",
  "Potential partnership","Project Atlas kickoff","Toronto office visit","AI capacity discussion",
  "Platform roadmap call","Operations review","Re: Communications plan","Space conference recap",
  "Possible dates in January","Solutions workshop"])("keeps ordinary subject %s",subject=>{
  const mercury = subject.startsWith("Space");
  const text = "Subject: "+subject+"\n\nHi Dana,\n\n"+(mercury?"FY2026 revenue was $983.6M.":claim)+"\n\nThanks,\nSam";
  expect(rows(text,mercury?"MRCY":"CLS")).toMatchObject([{status:"same",unread:["Subject: "+subject]}]);
});

it.each(["That figure is before intercompany eliminations.","That figure is after eliminations.",
  "That is before stock comp.","It is after FX hedges.","This is pre-refunds.","Both are post rebates.",
  "Read these as adjusted figures.","It was measured in yen.","Please treat these as estimates.",
  "We show it on an adjusted basis.","I converted that to euros for you.","Currency is CAD.",
  "The basis is pro forma.","The source is the analyst model."])("follows the reference in %s",note=>{
  for (const gap of [" ","\n\n"]) expect(rows(claim+gap+note)).toMatchObject([{status:"same",unread:[note.slice(0,-1)]}]);
});
it("reads the rate as an attribute",()=>{
  expect(rows("FY2025 gross margin was 12.1%. The rate is adjusted.")).toMatchObject([{status:"same",unread:["The rate is adjusted"]}]);
});
it.each(["Site revenue","Draft figures","Pre-tax","Mid-year","Post-merger","Enterprise segment",
  "Communications","Industrial figures","Division Enterprise","in AI","CAD","Per employee","10-Q","8-K",
  "Company Z","Issuer Four","What a supplier might book"])("keeps a qualified label %s",label=>{
  expect(rows(label+":\n- "+claim)).toMatchObject([{status:"same",unread:[label+":"]}]);
  const [subject] = rows("Subject: "+label+"\n\n"+claim);
  expect(subject.unread).toEqual(["Subject: "+label]);
});
it("follows a closing pointer across any number of paragraphs",()=>{
  const block = "- "+claim+"\n- "+claim;
  for (const [gap,note] of [["\n\n","Note: figures are illustrative"],["\n\n\n","These are estimates"]]) {
    const result = rows(block+gap+note+".");
    expect(result.map(r=>r.unread)).toEqual([[note],[note]]);
  }
});
it("preserves complete neighbouring text before headings",()=>{
  const long = "Opening "+ "material for discussion ".repeat(5)+"closing words";
  const text = "Subject: Agenda\n\n"+long+":\n- "+claim+" These are from the filing.";
  expect(rows(text)[0].unread).toEqual(["These are from the filing","Subject: Agenda",long+":"]);
});
it.each(["It runs a global network of sites.","It hosts our quarterly call.","She wants a forecast.",
  "I will review the preliminary deck.","Our team revised the agenda.","This meeting is in March.",
  "Those meetings took place in May.","This project has a new budget.","We hired a manager for that office.",
  "Our meeting is before the estimates session."])("quotes unpointed prose within a paragraph: %s",text=>{
  const [row] = rows(claim+" "+text);
  expect(row.status).toBe("same");
  expect(row.unread).toEqual([text.slice(0,-1)]);
});
it.each(["Revenue was $12.39B. Estimate, not actual.","Revenue was $12.39B. Q4 only.",
  "FY25 revenue was $12.39B. All in CAD, by the way.","FY25 revenue was $12.39B. These exclude fees.",
  "FY25 revenue was $12.39B. The figures are in EUR.","FY25 revenue was $12.39B. What follows is adjusted. FY25 revenue was $12.39B."])("blocks the affected row in %s",text=>{
  unchecked(rows(text).at(-1)!,text);
});
it.each(["AI overview","IT numbers","TOP figures","ALL results","Pre-read","Post-call","Mid-week",
  "per Sarah’s request","per Celestica’s 10-K","Per Dr. Jones","Site visit next week"])("compares the number under %s",label=>{
  expect(rows(label+":\n- "+claim)).toMatchObject([{status:"same"}]);
});

it.each(["Final draft","Head office","New project","Team operations","London office","Main factory"])("requires a figure complement in %s",label=>{
  for (const text of [label+":\n- "+claim,"Subject: "+label+"\n\n"+claim]) {
    expect(rows(text)).toMatchObject([{status:"same"}]);
    expect(rows(text.replace(label,label+" revenue"))).toMatchObject([{status:"same"}]);
  }
});
it.each(["From the 10-Q.","From the 8-K.","From the quarterly report.","From our budget.",
  "Converted to CAD.","Adjusted basis.","Restated totals."])("reads a short source or basis fragment: %s",fragment=>{
  expect(rows(claim+" "+fragment)).toMatchObject([{status:"same",unread:[fragment.slice(0,-1)]}]);
  expect(!!rows(claim+"\n\n"+fragment)[0].unread).toBe(fragment.includes("totals"));
});
it("shows an annual source and blocks a quarterly source",()=>{
  expect(rows(claim+" From the 10-K.")[0].unread).toBeUndefined();
  expect(rows("For Dev, from the 10-Q:\n- "+claim)).toMatchObject([{status:"same",unread:["For Dev, from the 10-Q:"]}]);
});
