import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const companies = new Map<string,Company>();
function rows(draft: string, ticker = "MRCY") {
  if (!companies.has(ticker)) {
    const file = new URL(`../public/snapshot/${ticker}.json`, import.meta.url);
    companies.set(ticker, JSON.parse(readFileSync(file,"utf8")).company);
  }
  const {figures} = checkDraft(draft,companies.get(ticker)!);
  for (const f of figures) {
    expect(draft.slice(f.start,f.end)).toBe(f.raw);
    if (f.status === "no_cell") {
      expect(f.cell).toBeUndefined();
      expect(f.fiscalYear).toBeUndefined();
      expect(f.metric).toBeUndefined();
    }
  }
  return figures;
}

it("keeps both dated amounts and quotes the ambiguous growth clause",()=>{
  const result = rows("FY2025 revenue was $912.0M, compared with $835.3M in FY2024, up 9.2%.");
  expect(result).toMatchObject([
    {status:"same",cell:{label:"Revenue",fiscalYear:2025,value:912020000}},
    {status:"same",cell:{label:"Revenue",fiscalYear:2024,value:835275000}},
    {status:"no_cell",description:'No cell. I don\'t read "up 9.2%" after a comparison.'},
  ]);
});

it("defaults the lead figure only and quotes the undated base",()=>{
  const result = rows("Revenue was $983.6M, up from $912.0M.");
  expect(result).toMatchObject([
    {status:"same",cell:{label:"Revenue",fiscalYear:2026,value:983622000}},
    {status:"no_cell",description:'No cell. No fiscal year for "up from $912.0M".'},
  ]);
  expect(result[0].description).toContain("No year in the draft. Compared with the latest filed year, FY2026. Same as filing ($983.6M)");
});

// Amounts, years and expected outcomes are literal examples from the annual reports.
const pairs = [
  ["MRCY",2025,"revenue","$912.0M","$835.3M","down 14.2%"],
  ["MRCY",2025,"gross margin","27.9%","23.5%","up 9.2%"],
  ["MRCY",2025,"R&D","$67.6M","$101.3M","down 33.2%"],
  ["CLS",2025,"net income","$832.5M","$428.0M","up 94.5%"],
  ["CLS",2025,"gross margin","12.1%","10.7%","an increase of 1.4%"],
  ["FORM",2025,"operating income","$57.1M","$64.8M","fell 11.9%"],
  ["ANET",2025,"inventory","$2.25B","$1.83B","rose 22.5%"],
  ["LAZR",2025,"revenue","$66.0M","$75.4M","down 12.4%"],
  ["ENPH",2025,"gross margin","46.6%","47.3%","a decrease of 0.7%"],
  ["RMD",2026,"revenue","$5.65B","$5.15B","grew 9.8%"],
] as const;
const joins = ["compared with","compared to","versus","vs."];
it.each(pairs.flatMap(([ticker,year,metric,current,base,change])=>joins.map(join=>({
  ticker,year,current,base,change,
  draft:`FY${year} ${metric} was ${current}, ${join} ${base} in FY${year-1}, ${change}.`,
}))))("keeps only the stated comparisons for $ticker — $draft",({draft,ticker,year,current,base,change})=>{
  expect(rows(draft,ticker)).toMatchObject([
    {raw:current,status:"same",fiscalYear:year},
    {raw:base,status:"same",fiscalYear:year-1},
    {status:"no_cell",description:`No cell. I don't read "${change}" after a comparison.`},
  ]);
});

const undated = [
  ["MRCY",2026,"Revenue","$983.6M","$912.0M"],
  ["MRCY",2026,"Gross margin","28.6%","27.9%"],
  ["CLS",2025,"Sales","$12.39B","$9.65B"],
  ["CLS",2025,"Net margin","6.7%","4.4%"],
  ["FORM",2025,"Net income","$54.4M","$69.6M"],
  ["LAZR",2025,"Inventory","$6.7M","$14.9M"],
  ["RMD",2026,"Operating margin","33.4%","32.7%"],
] as const;
it.each(undated.flatMap(([ticker,year,metric,current,base])=>[...joins,"from","up from","down from"].map(join=>({
  ticker,year,join,base,draft:`${metric} was ${current}, ${join} ${base}.`,
}))))("never dates the base by subtraction for $ticker — $draft",({ticker,year,join,base,draft})=>{
  const result = rows(draft,ticker);
  expect(result).toMatchObject([
    {status:"same",fiscalYear:year},
    {status:"no_cell",description:`No cell. No fiscal year for "${join} ${base}".`},
  ]);
  expect(result[0].description).toContain("Compared with the latest filed year, FY"+year+".");
});

it.each([
  ["FY2025 revenue was $912.0M, up 9.2% from FY2024.",["same","same"]],
  ["FY2025 revenue was $912.0M, up from $835.3M in FY2024.",["same","same"]],
  ["FY2025 revenue was $912.0M, down from $835.3M in FY2024.",["different","same"]],
  ["FY2025 gross margin was 27.9%, up from 23.5% in FY2024.",["same","same"]],
  ["FY2025 revenue was $912.0M, up from $835.3M in FY2024, up 9.2%.",["same","same","no_cell"]],
  ["FY2025 revenue was $912.0M and $835.3M in FY2024, down 14.2%.",["same","same","no_cell"]],
  ["FY2025 revenue was $912.0M, vs. $835.3M in FY2024, up 9.2% from FY2024.",["same","same","no_cell"]],
  ["FY2025 revenue was $912.0M, compared to $835.3M in FY2024, up about 9.2% on the year.",["same","same","no_cell"]],
  ["FY2025 revenue was $989M, versus $835.3M in FY2024, up 18%.",["different","same","no_cell"]],
  ["FY2025 revenue was $912.0M, versus $835.3M in FY2024, and net income was -$37.9M.",["same","same","no_cell"]],
  ["FY2025 revenue was $912.0M, versus $835.3M in FY2024, and FY2025 net income was -$37.9M.",["same","same","same"]],
  ["FY2025 revenue was $912.0M, versus $835.3M in FY2024, up nearly 9.2%.",["no_cell","no_cell","no_cell"]],
  ["FY2025 revenue grew 9.2% from $835.3M to $912.0M.",["same","no_cell","same"]],
  ["Revenue was $983.6M, up from $912.0M, up 7.9%.",["same","no_cell","no_cell"]],
  ["Revenue was $983.6M, up 7.9%.",["same","no_cell"]],
  ["Revenue was $983.6M and gross margin was 28.6%.",["same","no_cell"]],
  ["Revenue was $983.6M. Gross margin was 28.6%.",["same","same"]],
  ["Revenue grew from $912.0M to $983.6M.",["no_cell","no_cell"]],
  ["FY2025 revenue grew from $835.3M to $912.0M, up 9.2%.",["no_cell","same","no_cell"]],
] as const)("keeps each comparison local — %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status)).toEqual(expected);
});
