import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (path:string) => JSON.parse(readFileSync(new URL("../"+path+".json",import.meta.url),"utf8"));
const accounts = new Map<string,Company>();
function rows(text:string,ticker="CLS") {
  if (!accounts.has(ticker)) accounts.set(ticker,read("public/snapshot/"+ticker).company);
  const {figures} = checkDraft(text,accounts.get(ticker)!);
  for (const f of figures) expect(text.slice(f.start,f.end)).toEqual(f.raw);
  return figures;
}

type Review = [string,string,string,string,[string,string,string,string][]];
const review: Review[] = read("test/fixtures/review-14");
it.each(review)("review 14 %s %s %s",(_id,ticker,_kind,text,record)=>{
  const figures = rows(text,ticker);
  for (const [raw,label,,previous] of record) {
    if (!label) continue;
    const i = figures.findIndex(f=>f.raw===raw);
    expect(i,text+" "+raw).toBeGreaterThanOrEqual(0);
    const f = figures.splice(i,1)[0];
    const [truth,metric,year] = label.split(":");
    if (truth === "N") expect(f.status).toBe("no_cell");
    if (truth === "F") expect(f.status).not.toBe("same");
    if (truth === "T") {
      expect(f.status).not.toBe("different");
      if (f.cell) {
        const key = f.cell.unit === "USD" ? f.metric : f.cell.label.toLowerCase().replaceAll(" ","_");
        expect([key,f.fiscalYear]).toEqual([metric,Number(year)]);
      }
    }
    if (previous === "Same" || previous === "Diff") expect(f.status).toBe(previous === "Same" ? "same" : "different");
  }
  expect(figures.every(f=>f.status==="no_cell")).toBe(true);
});

const examples:[string,string,string,string][] = read("test/fixtures/context-18");
it.each(examples)("new %s %s %s",(ticker,_,text,codes)=>{
  expect(rows(text,ticker).map(f=>f.status[0])).toEqual([...codes.toLowerCase()]);
});

const claim = "FY2025 revenue was $12.39B.";
it.each(["Why this matters","Quick update before our call","Size of the business","Growth story",
  "Target accounts recap","FY2025 context before we meet","FY2025 after Monday","Next Thursday",
  "Numbers for our products team","For the customer call","From our partner portal notes","For the QBR",
  "From the 10-K","TL;DR on FY25","Dec 14 notes, FY2025 filing","For the CFO","SMB","FYI","As of Dec 12",
])("quotes neutral heading %s on both comparisons",heading=>{
  const pair = rows(heading+":\n- FY25 revenue: $12.39B\n\n- FY25 revenue: $9.65B");
  expect(pair.map(f=>f.status)).toEqual(["same","different"]);
  for (const row of pair) expect(row.description).toContain('under "' + heading + '"');
});

it.each(["Mid-year","Pre-acquisition","Post-merger","Analyst model","Stretch goal","Company A","Plan","Target numbers",
  "Cloud business","Growth rates","Before the deal","After restatement","After the adjustments","Before tax","Last fiscal year",
  "This quarter","Previous month","Next half","Prior period","JBL","APAC","UK","CCS","JPY","July","June to August",
])("blocks %s across gaps",heading=>{
  expect(rows(heading+":\n\n\n- "+claim+"\n\n\n- "+claim)).toMatchObject([{status:"no_cell"},{status:"no_cell"}]);
});

it.each([
  ["I went through the 10-K. "+claim,"s"],
  ["We met at Plant B. "+claim,"s"],
  ["Inventory as of Dec 31, 2025:\n- FY25 inventory: $2.19B","s"],
  ["Revenue and net income (FY2025):\n- Revenue: $12.39B\n- Net income: $832.5M\n- Gross profit: $1.49B","ssn"],
  ["FY25 highlights:\n\n- Revenue: $12.39B\n\nFY24 highlights:\n\n- Revenue: $9.65B","ss"],
  ["Guidance:\n\n- "+claim+"\n\nWe met on Friday. "+claim,"ns"],
  [claim+"\n\nAmounts below are adjusted.\n\n"+claim,"sn"],
  [claim+"\n\nNumbers above use euros.\n\n"+claim,"ns"],
  [claim+"\n\nAll figures exclude services.\n\n"+claim,"nn"],
  ["Everything below is non-GAAP.\n- "+claim,"n"],
  ["Subject: Guidance\nTo: Sam\nHi Sam,\n\n"+claim+"\n\n"+claim,"nn"],
  [claim+" That's great. It excludes inventory.","n"],
  [claim+" I'll bring the forecast. Will you join us?","s"],
  ["Revenue was $12.39B.\n\nAdjusted:\n- "+claim,"nn"],
])("context is local or directed in %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status[0])).toEqual([...expected]);
});
it("quotes only context the reader applied, after the named cell",()=>{
  expect(rows(claim)[0].description).not.toContain('"');
  expect(rows(claim+" I'll bring the forecast.")[0].description).not.toContain('"');
  expect(rows(claim+" These are from the filing.")[0].description).toContain('note "These are from the filing"');
  expect(rows("Figures below are from the filing.\n\n"+claim)[0].description).toContain('under "Figures below are from the filing"');
  const long = rows("Context for Thursday ".repeat(25)+":\n- "+claim)[0].description;
  expect(long).toContain('under "Context');
  expect(long.length).toBeLessThan(180);
});
