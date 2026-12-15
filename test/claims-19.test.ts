import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (s:string) => JSON.parse(readFileSync(new URL("../"+s+".json",import.meta.url),"utf8"));
const accounts = new Map<string,Company>();
function check(ticker:string,text:string) {
  if (!accounts.has(ticker)) accounts.set(ticker,read("public/snapshot/"+ticker).company);
  const rows = checkDraft(text,accounts.get(ticker)!).figures;
  for (const row of rows) expect(text.slice(row.start,row.end)).toBe(row.raw);
  return rows;
}

// Preserve the round 19 reading. The optional final field records a
// stricter surround decision without changing the historical benchmark.
const cases: [string,number,string,string,string,string?][] = read("test/fixtures/claims-19");
it.each(cases)("claim %s %i %s %s %s",(ticker,year,metric,original,text,codes=original)=>{
  const rows = check(ticker,text);
  expect(rows.map(f=>f.status)).toEqual([...codes].map(c=>c==="N"?"no_cell":c==="S"?"same":"different"));
  for (const [i,row] of rows.entries()) {
    if (codes[i]==="N") continue;
    const key = row.cell?.unit==="percent" && !metric.endsWith("_growth")
      ? row.cell.label.toLowerCase().replaceAll(" ","_") : row.metric;
    expect([key,row.fiscalYear]).toEqual([metric.replace(/_growth$/,""),year-i]);
    if (codes[i]==="W") expect(row.description).toMatch(/^Wrong direction/);
  }
});
const pairs:[string,string,string,(string|null)?,(string|null)?,string?][] = read("test/fixtures/pairs-19");
it.each(pairs.flatMap(([kind,a,b,second,first,currentSecond])=>
  [a,b].map((x,i)=>[kind,x,(i ? currentSecond ?? second : first) ?? ((kind==="draft")===(i===0)?"no_cell":"same")])))(
  "context %s %s",(kind,text,status)=>{
    expect(check("CLS",text)).toMatchObject([{status}]);
  },
);
const claim = "FY25 revenue was $12.39B.";
it.each(["-","*","•","·","▪","‣","–","—",">","a)","(1)","1.","i.","(iv)","B.","❖","●","◦","➢","‒"])("accepts a marker %s",marker=>{
  const rows=check("CLS","FY25:\n"+marker+" **Revenue:** $12.39B\n"+marker+" _Net income_: $832.5M");
  expect(rows).toMatchObject([{status:"same",metric:"revenue"},{status:"same",metric:"net_income"}]);
});
it.each(["adjusted","non-U.S.","organic","deferred","service","custom","unearned","non-GAAP","engineering","U.S."])("keeps %s attached",word=>{
  for (const x of ["Also, their FY25 "+word+" revenue was $12.39B, per EDGAR.",
    "Looks like "+word+" revenue hit $12.39B in FY25.",
    "Celestica generated $12.39B in FY25 "+word+" revenue.",
    "**FY25 "+word+" revenue:** $12.39B"]) expect(check("CLS",x),x).toMatchObject([{status:"no_cell"}]);
});
it.each([
  ["Also, their "+claim,"same"],["According to the draft, "+claim,"no_cell"],
  ["Also, Apple's "+claim,"no_cell"],["For context, your "+claim,"same"],
  ["Hi Netflix,\nFor context, your "+claim,"no_cell"],
  ["FY25 revenue was $12.39B, per the 10-K.","same"],
  ["FY25 revenue was $12.39B, per share.","no_cell"],
  ["FY25 revenue was $12.39B, versus last year.","no_cell"],
  ["FY25 revenue was $12.39B — down sharply.","no_cell"],
  ["FY25 revenue was $12.39B — solid year.","same"],
  ["FY25 revenue was $12.39B — $9.65B.","no_cell"],
  ["FY25 revenue was $12.39B, which is $832.5M.","no_cell"],
  ["FY25 net income was $832.5M — below FY24.","no_cell"],
  ["Organic sales in FY25 totaled $12.39B.","no_cell"],
  ["Their FY25 revenue: $12.39B, excluding the acquired plant.","no_cell"],
  ["FY25 revenue was $12.39B, not including taxes.","no_cell"],
  ["I saw that Celestica booked $12.39B of revenue in FY25.","same"],
  ["I saw that their FY25 revenue was $12.39B, which is a record.","same"],
  ["Notes from our call, FY25 revenue was $12.39B.","same"],
  ["Per the 10-K, the company's FY25 revenue was $12.39B.","same"],
  ["Their FY25 revenue was $12.39B. That is what I expected, excluding tax.","no_cell"],
  ["FY25 revenue was $12.39B. That's what I expected. These are adjusted.","no_cell"],
])("keeps the core strict in %s",(text,status)=>{
  expect(check("CLS",text).map(r=>r.status)).toEqual(text.match(/\$/g)!.map(()=>status));
});
it("names the alternatives to bare profit",()=>{
  expect(check("CLS","Their FY25 profit was $832.5M.")).toMatchObject([{
    status:"no_cell",description:expect.stringMatching(/operating income.*net income/i),
  }]);
});

it("does not choose a sales concept when the same year has two",()=>{
  const c:Company=read("public/snapshot/CLS").company;
  const revenue=c.facts.find(f=>f.metric==="revenue"&&f.fiscalYear===2025)!;
  c.facts.push({...revenue,tag:"us-gaap:SalesRevenueNet",value:7000000000});
  expect(checkDraft("Their FY25 sales were $12.39B.",c).figures).toMatchObject([{
    status:"no_cell",description:expect.stringMatching(/SalesRevenueNet/),
  }]);
});

it.each([
  ["We forecast FY25 revenue of $12.39B.","no_cell"],
  ["I estimated FY25 revenue of $12.39B.","no_cell"],
  ["I expect their FY25 revenue was $12.39B.","no_cell"],
  ["If helpful, here are the numbers: FY25 revenue was $12.39B.","same","no_cell"],
  ["FY25 revenue was $12.39B, less a discount.","no_cell"],
  ["FY25 revenue was $12.39B, a maximum.","no_cell"],
  ["FY25 revenue was $12.39B — nearly double.","no_cell"],
  ["I saw that FY25 revenue was $12.39B, which is a record.","same"],
  ["For reference, FY25 revenue was $12.39B — down sharply.","no_cell"],
  ["FY25 revenue was $12.39B, if funding comes through.","no_cell"],
  ["Revenue was $12.39B for the year ended December 31, 2025.","same"],
  ["Per the U.S. filing, revenue was $12.39B in FY2025.","same"],
  ["FY25 revenue was $12.39B, which I expected.","same","no_cell"],
  ["FY25 revenue was $12.39B, which I expected, before tax.","no_cell"],
  ["A year ago, their FY25 revenue was $12.39B.","no_cell"],
  ["Flex's numbers: FY25 revenue was $12.39B.","no_cell"],
  ["FY25 revenue was $12.39B, after adjustments.","no_cell"],
  ["FY25 revenue was $12.39B, compared with FY24.","no_cell"],
  ["FY25 revenue was $12.39B, less than forecast.","no_cell"],
  ["I estimated that their FY25 revenue was $12.39B.","no_cell"],
  ["The company's FY25 revenue was $12.39B — as filed.","same"],
  ["Looks like FY25 sales were $12.39B, per EDGAR.","same","no_cell"],
])("preserves the whole assertion in %s",(text,original,status=original)=>{
  expect(check("CLS",text)).toMatchObject([{status}]);
});

it.each([
  ["I used adjusted numbers throughout.\n\n"+claim,"no_cell"],
  [claim+"\n\nWe used the non-GAAP basis in this email.","no_cell"],
  ["I expected to discuss the forecast.\n\n"+claim,"same"],
  [claim+"\n\nI will bring the document for the meeting.","same"],
  ["Numbers if we win the deal:\n- "+claim,"no_cell"],
  ["FY25 revenue was $12.39B, a decline year on year.","no_cell"],
  ["FY25 revenue was $12.39B — a drop.","no_cell"],
  ["FY25 revenue was $12.39B — at most.","no_cell"],
  ["FY25 revenue was $12.39B, without restructuring costs.","no_cell"],
  ["FY25 revenue was $12.39B, falling year over year.","no_cell"],
  ["Revenue: $12.39B (FY25), per the 10-K.","same"],
  ["FY25 revenue was $12.39B, which is unchanged.","no_cell"],
  ["For context, your FY25 revenue was $12.39B, excluding tax.","no_cell"],
  ["One more thing, their FY25 revenue was $12.39B.","same"],
  ["Your FY25 sales were $12.39B — more than before.","no_cell"],
  ["We estimated the figures throughout this note.\n\n"+claim,"no_cell"],
])("reserves the direction and basis of %s",(text,status)=>{
  expect(check("CLS",text)).toMatchObject([{status}]);
});
