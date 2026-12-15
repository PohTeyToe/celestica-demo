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
    if (truth==="N") expect(f.status,text).toBe("no_cell");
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
  expect(result).toMatchObject([{status:group==="pointing" ? "no_cell" : "same"}]);
  if (group==="ordinary") expect(result[0].description).not.toContain('"');
});

const claim = "FY2025 revenue was $12.39B.";
it.each(["Site visit next week","Factory tour follow-up","Program review prep","Draft for your review",
  "Potential partnership","Project Atlas kickoff","Toronto office visit","AI capacity discussion",
  "Platform roadmap call","Operations review","Re: Communications plan","Space conference recap",
  "Possible dates in January","Solutions workshop"])("keeps ordinary subject %s",subject=>{
  const mercury = subject.startsWith("Space");
  const text = "Subject: "+subject+"\n\nHi Dana,\n\n"+(mercury?"FY2026 revenue was $983.6M.":claim)+"\n\nThanks,\nSam";
  expect(rows(text,mercury?"MRCY":"CLS")).toMatchObject([{status:"same"}]);
});

it.each(["That figure is before intercompany eliminations.","That figure is after eliminations.",
  "That is before stock comp.","It is after FX hedges.","This is pre-refunds.","Both are post rebates.",
  "Read these as adjusted figures.","It was measured in yen.","Please treat these as estimates.",
  "We show it on an adjusted basis.","I converted that to euros for you.","Currency is CAD.",
  "The basis is pro forma.","The source is the analyst model."])("follows the reference in %s",note=>{
  for (const gap of [" ","\n\n"]) expect(rows(claim+gap+note)).toMatchObject([{status:"no_cell"}]);
});
it("reads the rate as an attribute",()=>{
  expect(rows("FY2025 gross margin was 12.1%. The rate is adjusted.")).toMatchObject([{status:"no_cell"}]);
});
it.each(["Site revenue","Draft figures","Pre-tax","Mid-year","Post-merger","Enterprise segment",
  "Communications","Industrial figures","Division Enterprise","in AI","CAD","Per employee","10-Q","8-K",
  "Company Z","Issuer Four","What a supplier might book"])("keeps a qualified label %s",label=>{
  for (const text of [label+":\n- "+claim,"Subject: "+label+"\n\n"+claim]) expect(rows(text)).toMatchObject([{status:"no_cell"}]);
});
it("scopes a closing pointer over one blank line, including the whole list",()=>{
  const block = "- "+claim+"\n- "+claim;
  expect(rows(block+"\n\nNote: figures are illustrative.")).toMatchObject([{status:"no_cell"},{status:"no_cell"}]);
  expect(rows(block+"\n\n\nThese are estimates.")).toMatchObject([{status:"same"},{status:"same"}]);
});
it("quotes each neutral line separately and preserves both ends",()=>{
  const long = "Opening "+ "material for discussion ".repeat(5)+"closing words";
  const text = "Subject: Agenda\n\n"+long+":\n- "+claim+" These are from the filing.";
  const [result,...quotes] = rows(text)[0].description.split("\n");
  expect(result).toContain("FY2025 Revenue");
  expect(quotes).toHaveLength(3);
  expect(quotes).toContain('under "Agenda"');
  expect(quotes).toContain('note "These are from the filing"');
  const heading = quotes.find(s=>s.startsWith('under "Opening'))!;
  expect(heading).toMatch(/….*closing words"$/);
  expect(heading.length).toBeLessThanOrEqual(88);
});
it.each(["It runs a global network of sites.","It hosts our quarterly call.","She wants a forecast.",
  "I will review the preliminary deck.","Our team revised the agenda.","This meeting is in March.",
  "Those meetings took place in May.","This project has a new budget.","We hired a manager for that office.",
  "Our meeting is before the estimates session."])("leaves unpointed prose unquoted: %s",text=>{
  const [row] = rows(claim+" "+text);
  expect(row.status).toBe("same");
  expect(row.description).not.toContain('"');
});
it.each(["Revenue was $12.39B. Estimate, not actual.","Revenue was $12.39B. Q4 only.",
  "FY25 revenue was $12.39B. All in CAD, by the way.","FY25 revenue was $12.39B. These exclude fees.",
  "FY25 revenue was $12.39B. The figures are in EUR.","FY25 revenue was $12.39B. What follows is adjusted. FY25 revenue was $12.39B."])("blocks the affected row in %s",text=>{
  expect(rows(text).at(-1)?.status).toBe("no_cell");
});
it.each(["AI overview","IT numbers","TOP figures","ALL results","Pre-read","Post-call","Mid-week",
  "per Sarah’s request","per Celestica’s 10-K","Per Dr. Jones","Site visit next week"])("treats %s as a neutral label",label=>{
  expect(rows(label+":\n- "+claim)).toMatchObject([{status:"same"}]);
});

it.each(["Final draft","Head office","New project","Team operations","London office","Main factory"])("requires a figure complement in %s",label=>{
  for (const text of [label+":\n- "+claim,"Subject: "+label+"\n\n"+claim]) {
    expect(rows(text)).toMatchObject([{status:"same"}]);
    expect(rows(text.replace(label,label+" revenue"))).toMatchObject([{status:"no_cell"}]);
  }
});
it.each(["From the 10-Q.","From the 8-K.","From the quarterly report.","From our budget.",
  "Converted to CAD.","Adjusted basis.","Restated totals."])("reads a short source or basis fragment: %s",fragment=>{
  for (const gap of [" ","\n\n"]) expect(rows(claim+gap+fragment)).toMatchObject([{status:"no_cell"}]);
});
it("shows an annual source and blocks a quarterly source",()=>{
  expect(rows(claim+" From the 10-K.")[0].description).toContain('note "From the 10-K"');
  expect(rows("For Dev, from the 10-Q:\n- "+claim)).toMatchObject([{status:"no_cell"}]);
});
