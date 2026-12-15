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
it.each(review)("review 13 %s %s %s",(_id,ticker,family,text,record)=>{
  const labels = record.filter(([,label])=>label);
  const rows = check(ticker,text);
  expect(rows.map(f=>f.raw),text).toEqual(labels.map(([raw])=>raw));
  rows.forEach((f,i)=>{
    const [truth,metric,year] = labels[i][1].split(":");
    if (truth === "N") expect(f.status,text).toBe("no_cell");
    if (truth === "F") expect(f.status,text).toBe("different");
    // A dated level under a relative heading is deliberately unreadable.
    // Table grids and a date embedded in a metric are outside the grammar.
    const grid = text.includes("|---");
    const embeddedDate = /\((?:FY|fiscal)\s*(?:year )?\d+\):/i.test(f.context);
    if (truth === "T" && !grid && !embeddedDate && !family.endsWith("/adv-relyear")) {
      expect(f.status,text).toBe("same");
    }
    if (truth === "T" && f.cell) {
      const measure = f.cell.unit === "percent" ? f.cell.label.toLowerCase().replaceAll(" ","_") : f.metric;
      expect([f.status,measure,f.cell.fiscalYear],text).toEqual(["same",metric,Number(year)]);
    }
  });
});

// The optional last column is the current verdict. Historical scoring still reads the original.
const field: [string,string,string,string?,string?][] = read("test/fixtures/context");
it.each(field)("builder context %s %s",(ticker,text,original,previous=original,codes=previous)=>{
  const rows = check(ticker,text);
  expect(rows.map(f=>f.raw)).toEqual(text.match(/-?\$[\d.]+[MB]|[\d.]+%/g));
  rows.forEach((f,i)=>{
    expect(f.status).toBe(codes[i] === "N" ? "no_cell" : codes[i] === "T" ? "same" : "different");
  });
});

const claim = "FY25 revenue was $12.39B";
it.each([
  "10-Q","8-K","4Q","Q4","fourth quarter","H1","first half","2H","annualized","quarterly","LTM","prior year",
  "the year after FY24","ex-tax","constant currency","normalized","gross of charges","APAC","Brazilian",
  "Australia","international","division","forecast","unaudited","if approved","cash flow","backlog",
  "net income","gross margin","segment 7","business unit","run-rate","street estimates","orders",
])("reads %s in all four context positions",word=>{
  for (const text of [word+"\n\n- "+claim,word+":\n"+claim,claim+"\n"+word,claim+". Note: "+word+"."]) {
    expect(check("CLS",text),text).toMatchObject([{status:"no_cell"}]);
  }
});
it.each(["10-K","20-F","40-F","today","tomorrow","Friday","yesterday","CLS","Revenue","sales"])("does not block %s",word=>{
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

it.each([
  ["A couple of numbers before Thursday:\n- FY25 revenue: $12.39B","S"],
  ["FY25 revenue was $12.39B. Note that it excludes acquisitions.","N"], // Previously S. The subject after "that" refers back.
  ["FY25 revenue was $12.39B. That's great. It excludes acquisitions.","N"], // Previously S. The subject refers to the figure.
  ["FY25 revenue was $12.39B.\nThese are adjusted.","N"],
  ["FY25 revenue was $12.39B\nNote these are adjusted","N"],
  ["FY25 revenue was $12.39B.\n\nThese are adjusted.","N"],
  ["For FY2025\n\n- Revenue: $12.39B\n\n- Revenue: $12.39B","SS"],
  ["Revenue was $12.39B in FY\n25. FY25 inventory was $2.19B.","SS"],
  ["Fiscal\n2025 revenue: $12.39B","S"],
  ["Adjusted:\n\nRevenue: $12.39B\nInventory: $2.19B","NN"],
  ["The year immediately before FY25:\n- Revenue: $12.39B","N"],
  ["Adjusted:\n\n- Gross margin: 12.1%\n\n- Revenue: $12.39B","NN"],
  ["Adjusted:\n\n\n- Revenue: $12.39B","N"],
  ["FY25 revenue was $12.39B\nin Canadian dollars","N"],
  ["FY25 revenue was $12.39B. This year is preliminary.","N"],
  ["Hey Mai,\nRevenue was $12.39B.\nWith gratitude,\nLee\n\nAdjusted figures:\n- Net income: $832.5M","SN"],
  ["Hi Jordan,\nFY25 revenue was $12.39B.\n— Sue\nNet income was 832500000 dollars in FY25.","SS"],
  ["Hi Jordan,\nFY25 revenue was $12.39B.\n— Sue\nNet income was 823500000 dollars in FY25.","SD"],
  ["Hi Paula,\nFY25 revenue was $12.39B.\nThanks,\nSam\n\nFY25 inventory: $2.19B.","SS"],
  ["Hi Paula,\nFY25 revenue was $12.39B.\nThanks,\nSam\n\nFY25 inventory: 999999999","SN"],
  ["FY25 revenue: $12.39B\n  excluding fees\n- FY25 gross margin: 12.1%","NS"],
  ["Numbers for FY25\n- FY25 revenue: $12.39B\n  on a constant currency basis\n- Net income: $832.5M","NS"],
  ["Non-GAAP,\nYour FY25 revenue was $12.39B.","N"],
  ["FY25 revenue was $12.39B.\nHello,\nJin\n\nFY25 revenue was nine billion dollars.","SN"],
])("guards the boundary around %s",(text,codes)=>{
  expect(check("CLS",text).map(f=>f.status[0])).toEqual([...codes.toLowerCase()]);
});

it.each([
  ["Region 73:\n- FY25 revenue: $12.39B","N"],
  ["Results for window 9:\n\n- FY25 revenue: $12.39B","N"],
  ["4Q 25\n- FY25 revenue: $12.39B","N"],
  ["FY25 revenue was $12.39B.\nNote: window 9 is still open.","N"],
  ["FY25 revenue: $12.39B\nTeam 7 only","N"],
  ["The year before Monday's FY25 review:\n- Revenue: $12.39B","N"],
  ["For Jordan and Lee:\n- FY25 revenue: $12.39B","S"],
  ["FY25 revenue was $12.39B\n- Revenue fell\n- FY25 revenue was $12.39B","SN"],
  ["Hello Sam,\nFY25 revenue was $12.39B.\nRegards,\nJess\nAdjusted\n- FY25 revenue: $12.39B","SN"],
  ["Hello Sam,\nFY25 revenue was $12.39B.\nThanks,\nJohn\n\nP.S. FY25 net income was $428M.","SD"],
  ["FY25 revenue was $12.39B\n- FY25 revenue was 123\n- FY25 revenue was $12.39B","SNS"],
  ["FY25 revenue was $12.39B\n- Revenue: $12.39B CAD","SN"],
  ["USD in the 10-Q:\n- FY25 revenue: $12.39B","N"],
  ["CAD in the 10-Q:\n- FY25 revenue: $12.39B","N"],
  ["Per the SEC filing, revenue was $12.39B in FY25.","S"],
  ["Per the U.S. filing, deferred revenue was $12.39B in FY25.","N"],
  ["As filed, non-GAAP:\n- Revenue: $12.39B","N"],
  ["FY25 operating margin:\n- Net margin: 6.7%\n- Operating margin: 8.4%","NS"],
  ["Inventory:\n\nGross margin: 12.1%\nInventory: $2.19B","NS"],
  ["One-off cost removed:\n- FY25 revenue: $12.39B","N"],
])("checks context and keeps claimed numbers in %s",(text,codes)=>{
  expect(check("CLS",text).map(f=>f.status[0])).toEqual([...codes.toLowerCase()]);
});

it.each([
  "For France and Germany", "Before the acquisition", "This reporting year",
  "Sri Lankan division", "South African", "Outside the UK", "EMEA",
  "Distributor channel", "Our overseas customers", "Czech", "Year-ago",
  "Notes from our European team", "Parent only, excluding subsidiaries",
  "The quarter after FY24", "Revenue growth", "A change in bookings",
])("preserves scope in %s",label=>{
  expect(check("CLS",label+":\n\n- FY25 revenue: $12.39B")).toMatchObject([{status:"no_cell"}]);
});
