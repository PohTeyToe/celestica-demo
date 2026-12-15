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

// Retain the original codes alongside the current verdict where the pointer rule changed it.
const examples:[string,string,string,string,string?][] = read("test/fixtures/context-18");
it.each(examples)("new %s %s %s",(ticker,_,text,original,codes=original)=>{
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
  [claim+" That's great. It excludes inventory.","n"], // Previously s. The subject refers to the figure.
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
  expect(long.split("\n")[1].length).toBeLessThanOrEqual(88);
});

it.each([
  ["Before we closed FY25:\n- "+claim,"s"],
  ["All numbers below are in EUR.\n\n- "+claim+"\n\n- "+claim,"nn"],
  [claim+"\n\nAll figures below are estimates.\n\n"+claim,"sn"],
  [claim+"\n\nAll figures above are estimates.\n\n"+claim,"ns"],
  [claim+"\n\nAll numbers are in CAD:\n- "+claim,"nn"],
  [claim+" "+claim+"\nBoth are adjusted.","nn"],
  ["Adjusted:\n- "+claim+"\nWe've booked the room.\n- "+claim,"ns"],
  [claim+" The customer wants guidance by Thursday.","s"],
  ["We need guidance before the call. "+claim,"s"],
  ["We can meet next year:\n- "+claim,"n"],
  ["The amounts below are in Canadian dollars:\n\n"+claim,"n"],
  ["For the next fiscal 2025:\n- "+claim,"n"],
  ["Revenue and net income:\n- FY25 gross margin: 12.1%","n"],
  ["FY25:\n- Revenue: $12.39B\n\n\n- Net income: $832.5M","ss"],
  ["Adjusted:\n- "+claim+"\n\nI saw Celestica reported FY25 net income of $832.5M.","ns"],
  ["Subject: Adjusted earnings\nHi Dana,\n- "+claim+"\n\nBest,\nJo\nP.S. "+claim,"nn"],
  ["Subject: FYI\n\nHi Dee,\n\n"+claim+" All amounts are preliminary.","n"],
  ["Headline numbers for the meeting:\n- "+claim+"\n- FY2025 net income: $832.5M\nBoth amounts are non-GAAP.","nn"],
  [claim+" We will discuss any change in the forecast. The figures are adjusted.","n"],
  ["## FY25\n\n- Revenue: $12.39B\n\n## FY24\n\n- Revenue: $9.65B","ss"],
])("preserves the reach of %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status[0])).toEqual([...expected]);
});

it.each([
  ["Everything here is adjusted.\n- "+claim+"\n- "+claim,"nn"],
  ["The amounts are in euros.\n- "+claim,"n"],
  ["FY25 figures:\n- Revenue: $12.39B\n- Net income: $832.5M\nBoth figures are estimates.","nn"],
  ["The amounts are estimates.\n\n"+claim,"s"],
  ["These are adjusted. "+claim,"n"],
  ["Actual results:\n- "+claim+"\n\nOur team will meet on Tuesday.\n- "+claim,"ss"],
  ["FY25 notes before we meet:\n\n- Revenue: $12.39B\n\n- Inventory: $2.19B","ss"],
  ["FY25 notes before the acquisition:\n\n- Revenue: $12.39B\n\n- Inventory: $2.19B","nn"],
  ["Notes from 14 December:\n- "+claim,"s"],
  ["FY25 numbers, as of Dec. 14:\n- "+claim,"s"],
  [claim+" Best case.","n"],
  [claim+" The program team wants a call after the plant visit.","s"],
  [claim+" Their manager is checking the forecast.","s"],
  [claim+" We discussed the estimates. Those amounts exclude the acquisition.","n"],
  [claim+" Adjusted for currency.","n"],
  ["Subject: estimates\nHi team,\n\n"+claim+"\n\nBest,\nJo\nP.S. "+claim,"nn"],
  ["The attached figures are non-GAAP.\n\n"+claim,"n"],
  ["Before we closed FY25:\n- Revenue: $12.39B","s"],
  ["Freeform ABCDEFGHIJK:\n- "+claim,"s"],
  ["Company B:\n- "+claim,"n"],
])("reads a paragraph and its items in %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status[0])).toEqual([...expected]);
});

it.each([
  ["The amounts are estimates.\n\n\n- "+claim+"\n\n- "+claim,"nn"],
  ["For FY25.\n\n- Revenue: $12.39B\n\n- Net income: $832.5M","ss"],
  ["Adjusted.\n- "+claim+"\n\n- "+claim+"\n\n"+claim,"nns"],
  ["The amounts are adjusted.\n\n"+claim,"s"],
  ["- "+claim+"\n- "+claim+"\nResults are adjusted.","nn"],
  ["- "+claim+"\n- "+claim+"\nEstimate, not actual.","nn"],
  [claim+" Our group will discuss guidance tomorrow.","s"],
  [claim+" These amounts will be revised.","n"],
])("distinguishes a list introduction from a prose paragraph in %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status[0])).toEqual([...expected]);
});
