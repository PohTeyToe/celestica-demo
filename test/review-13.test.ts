import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (name:string) => JSON.parse(readFileSync(new URL("../"+name+".json",import.meta.url),"utf8"));
const companies = new Map<string,Company>();
function check(ticker:string,text:string) {
  if (!companies.has(ticker)) companies.set(ticker,read("public/snapshot/"+ticker).company);
  const {figures} = checkDraft(text,companies.get(ticker)!);
  for (const row of figures) expect(text.slice(row.start,row.end)).toBe(row.raw);
  return figures;
}

// The two recorded result columns are evidence, never the oracle. The
// review labels use the ratio name for percentages and the fact for USD.
type Draft = [string,string,string,string,[string,string,string,string][]];
const review: Draft[] = read("test/fixtures/review-13");
it.each(review)("review 13 %s %s %s",(_id,ticker,_family,text,record)=>{
  const labels = record.filter(([,label])=>label);
  const rows = check(ticker,text);
  expect(rows.map(f=>f.raw),text).toEqual(labels.map(([raw])=>raw));
  rows.forEach((f,i)=>{
    const [truth,metric,year] = labels[i][1].split(":");
    if (truth === "N") expect(f.status,text).toBe("no_cell");
    if (truth === "F") expect(f.status,text).toBe("different");
    if (truth === "T" && f.cell) {
      const measure = f.cell.unit === "percent" ? f.cell.label.toLowerCase().replaceAll(" ","_") : f.metric;
      expect([f.status,measure,f.cell.fiscalYear],text).toEqual(["same",metric,Number(year)]);
    }
  });
});

const field: [string,string,string][] = read("test/fixtures/context");
it.each(field)("builder context %s %s",(ticker,text,codes)=>{
  const rows = check(ticker,text);
  expect(rows.map(f=>f.raw)).toEqual(text.match(/-?\$[\d.]+[MB]|[\d.]+%/g));
  rows.forEach((f,i)=>{
    if (codes[i] === "N") expect(f.status).toBe("no_cell");
    if (f.cell) expect(f.status).toBe(codes[i] === "T" ? "same" : "different");
  });
});

const claim = "FY25 revenue was $12.39B";
it.each([
  "4Q","Q4","fourth quarter","H1","first half","2H","annualized","quarterly","LTM","prior year",
  "the year after FY24","ex-tax","constant currency","normalized","gross of charges","EMEA","Brazilian",
  "Australia","international","division","forecast","unaudited","if approved","cash flow","backlog",
  "net income","gross margin","segment 7","business unit","run-rate","street estimates","orders",
])("reads %s in all four context positions",word=>{
  for (const text of [word+"\n\n- "+claim,word+":\n"+claim,claim+"\n"+word,claim+". Note: "+word+"."]) {
    expect(check("CLS",text),text).toMatchObject([{status:"no_cell"}]);
  }
});
it.each(["10-K","10-Q","8-K","20-F","40-F","today","tomorrow","Friday","yesterday","CLS","Revenue","sales"])("does not block %s",word=>{
  expect(check("CLS",word+":\n\n- "+claim)).toMatchObject([{status:"same"}]);
});
it.each([
  ["Revenue - $12.39B","S"],["Revenue: -$12.39B","D"],
  ["Revenue: $12.39B in fiscal year\n2025","S"],
  ["Revenue: $12.39B in FY\n25","S"],
  ["Revenue: $12.39B in fiscal\n2025","S"],
  ["Revenue\n- Revenue: $12.39B\n- Gross margin: 12.1%","SN"],
  ["Margin\n- Gross margin: 12.1%\n- Revenue: $12.39B","SN"],
  ["FY24:\n\n- Revenue: $9.65B\n- Net income: $428M","SS"],
  [claim+". This looks good.","S"],
  [claim+".\nBest wishes,\nMei\n604-555-0112\nPS - FY25 net income was $428M.","SD"],
  [claim+".\n— Sal\nFY25 inventory was $2.19B.","SS"],
  [claim+".\nThanks,\nKim\n$555.0M","SN"],
  [claim+"\nper diluted share","N"],
  ["FY25 recurring revenue: $12.39B","N"],
])("keeps dates, signs, claims and signatures separate in %s",(text,codes)=>{
  expect(check("CLS",text).map(f=>f.status[0])).toEqual([...codes.toLowerCase()]);
});
