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

const neither = "No cell. I can't check the direction because neither amount has a fiscal year.";
it("explains why neither side has a cell",()=>{
  const result = rows("Revenue was $983.6M, up from $912.0M.");
  expect(result).toMatchObject([
    {status:"no_cell",description:neither},
    {status:"no_cell",description:neither},
  ]);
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
  const directed = join === "up from" || join === "down from";
  expect(result).toMatchObject([
    {status:"no_cell",description:directed ? neither : expect.stringContaining("No fiscal year")},
    {status:"no_cell",description:directed ? neither : `No cell. No fiscal year for "${join} ${base}".`},
  ]);
  expect(result[0].description).not.toContain("FY"+year);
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
  ["FY2025 revenue grew 9.2% from $835.3M to $912.0M.",["no_cell","no_cell","no_cell"]],
  ["Revenue was $983.6M, up from $912.0M, up 7.9%.",["no_cell","no_cell","no_cell"]],
  ["Revenue was $983.6M, up 7.9%.",["same","same"]],
  ["Revenue was $983.6M and gross margin was 28.6%.",["same","same"]],
  ["Revenue was $983.6M. Gross margin was 28.6%.",["same","same"]],
  ["Revenue grew from $912.0M to $983.6M.",["no_cell","no_cell"]],
  ["FY2025 revenue grew from $835.3M to $912.0M, up 9.2%.",["no_cell","no_cell","no_cell"]],
] as const)("keeps each comparison local — %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status)).toEqual(expected);
});

it.each([
  ["Revenue was $983.6M, up 7.9% from FY2024, and gross margin was 28.6% in FY2026.",[null,null,2026],"FY2024"],
  ["FY2025 revenue was $912.0M, up 9.2% to $983.6M in FY2026.",[2025,null,2026],"two amounts"],
  ["FY2025 revenue was $912.0M, up 7.9% to $983.6M in FY2026.",[2025,null,2026],"two amounts"],
  ["FY2025 revenue was $912.0M, while FY2024 revenue was $835.3M, up 9.2%.",[2025,2024,null],"after a comparison"],
] as const)("keeps the stated levels and explains the unbound rate — %s",(text,years,reason)=>{
  const result = rows(text);
  expect(result.map(f=>f.cell?.fiscalYear ?? null)).toEqual(years);
  expect(result.map(f=>f.status)).toEqual(years.map(year=>year ? "same" : "no_cell"));
  expect(result.find(f=>f.raw.endsWith("%"))!.description).toContain(reason);
});

// The levels, rates and input years come from the saved annual statements.
const annual = [
  ["MRCY","$912.0M","$835.3M","9.2%","7.9%"],
  ["CLS","$12.39B","$9.65B","28.5%","9.2%"],
] as const;
for (const [ticker,amount,base,right,wrong] of annual) {
  for (const [rate,status] of [[right,"same"],[wrong,"different"]] as const) {
    it.each([
      [`FY2025 revenue grew ${rate}.`,[status]],
      [`FY2025 revenue was ${amount}, up ${rate}.`,["same",status]],
      [`FY2025 revenue grew ${rate} to ${amount}.`,[status,"same"]],
      [`Revenue grew ${rate} to ${amount} in FY2025.`,[status,"same"]],
      [`FY2025 revenue was ${amount}, up ${rate} from FY2024.`,["same",status]],
      [`FY2025 revenue was ${amount}, up ${rate} over FY2024.`,["same",status]],
      [`FY2025 revenue was ${amount}, up ${rate} year over year.`,["same",status]],
      [`FY2025 revenue growth was ${rate} from FY2024.`,[status]],
    ] as const)(ticker+" compares one annual move — %s",(text,expected)=>{
      const result = rows(text,ticker);
      expect(result.map(f=>f.status)).toEqual(expected);
      const cell = result.find(f=>f.raw===rate)?.cell;
      expect(cell).toMatchObject({label:"Revenue growth",fiscalYear:2025,display:right});
      expect(cell?.inputs.map(f=>f.fiscalYear)).toEqual([2025,2024]);
    });
  }

  const claim = `FY2025 revenue was ${amount}, up ${right}`;
  const move = `FY2025 revenue grew ${right} to ${amount}`;
  // Add one comparison, even if the second clause repeats the whole metric.
  for (const join of ["compared with","compared to","versus","vs.","vs","while","whereas","against","and","but","with"]) {
    const other = `, ${join} FY2024 revenue was ${base}.`;
    it.each([
      [claim+other,["same","no_cell","same"]],
      [move+other,["no_cell","same","same"]],
      [claim+" from FY2024"+other,["same","no_cell","same"]],
      [claim+" over FY2024"+other,["same","no_cell","same"]],
      [claim+" year over year"+other,["same","no_cell","same"]],
    ] as const)(ticker+" excludes the rate across a join — %s",(text,expected)=>{
      const result = rows(text,ticker);
      expect(result.map(f=>f.status)).toEqual(expected);
      expect(result.filter(f=>f.cell).map(f=>f.fiscalYear)).toEqual([2025,2024]);
    });
  }
}

it.each([
  ["MRCY",2026,2025,"$983.6M","7.9%","9.2%"],
  ["CLS",2025,2024,"$12.39B","28.5%","9.2%"],
] as const)("uses the latest filing with a notice for undated %s growth",(ticker,year,prior,amount,right,wrong)=>{
  for (const ending of [" from FY"+prior," over FY"+prior]) {
    expect(rows(`Revenue was ${amount}, up ${right}${ending}.`,ticker).map(f=>f.status)).toEqual(["no_cell","no_cell"]);
  }
  for (const ending of [""," year over year"]) {
    for (const [rate,status] of [[right,"same"],[wrong,"different"]] as const) {
      const result = rows(`Revenue was ${amount}, up ${rate}${ending}.`,ticker);
      expect(result.map(f=>f.status)).toEqual(["same",status]);
      expect(result[1].description).toContain("Compared with the latest filed year, FY"+year+".");
      expect(result[1].cell?.inputs.map(f=>f.fiscalYear)).toEqual([year,prior]);
    }
  }
  const [growth] = rows("Revenue grew "+right+" from FY2023.",ticker);
  expect(growth.status).toBe("no_cell");
  expect(growth.description).toContain("FY2023");
});

it.each([
  ["revenue","grew","9.2%","Revenue growth"],
  ["gross profit","rose","29.9%","Gross profit growth"],
  ["operating income","rose","86.7%","Operating income (loss) growth"],
  ["net income","grew","72.5%","Net income (loss) growth"],
  ["R&D","fell","33.2%","R&D expense growth"],
  ["capital spending","fell","42.3%","Capital spending growth"],
  ["inventory","declined","0.7%","Inventory growth"],
])("requires the preceding year for %s growth",(metric,verb,rate,label)=>{
  const claim = `FY2025 ${metric} ${verb} ${rate}`;
  for (const prep of ["from","over"]) {
    const [growth] = rows(`${claim} ${prep} FY2024.`);
    expect(growth).toMatchObject({status:"same",cell:{label,fiscalYear:2025}});
    expect(growth.cell?.inputs.map(f=>f.fiscalYear)).toEqual([2025,2024]);
    for (const base of ["FY2020","FY2023","FY2025","FY2026"]) {
      const [bad] = rows(`${claim} ${prep} ${base}.`);
      expect(bad.status).toBe("no_cell");
      expect(bad.description).toContain(base);
    }
  }
  expect(rows(claim+", and gross margin was 28.6% in FY2026.").map(f=>f.status)).toEqual(["no_cell","same"]);
});

it.each([""," from FY2024"," over FY2024"," year over year"].flatMap(period=>{
  const claim = "FY2025 revenue was $912.0M, up 9.2%"+period;
  const undated = period.includes("FY2024") ? "no_cell" : "same";
  return [
    [claim+" and sales were $912.0M.",["same","no_cell",undated]],
    [claim+" to $983.6M in FY2026.",["same","no_cell","same"]],
    [claim+" with FY2026 gross margin of 28.6%.",["same","no_cell","same"]],
    [claim+" and gross margin was 27.9% in FY2025.",["same","no_cell","same"]],
    [claim+" and sales grew 9.2%.",["same","no_cell","no_cell"]],
    [claim+" in Q3.",["no_cell","no_cell"]],
    [claim.slice(7)+", and gross margin was 27.9% in FY2025.",[undated,"no_cell","same"]],
  ] as const;
}))("one more level, rate or period blocks growth — %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status)).toEqual(expected);
});

it.each([
  ["FY2025 revenue grew 9.2% to $983.6M in FY2026.",["no_cell","same"]],
  ["FY2025 revenue grew 9.2% to $912.0M and sales were $912.0M.",["no_cell","same","same"]],
  ["FY2025 revenue grew 9.2% to $912.0M, up 9.2%.",["no_cell","same","no_cell"]],
  ["FY2025 revenue grew 9.2% to $912.0M in Q3.",["no_cell","no_cell"]],
  ["Revenue grew 9.2% to $912.0M, and inventory was $332.9M in FY2025.",["no_cell","same","same"]],
  ["FY2025 revenue grew 9.2% while inventory was $332.9M.",["no_cell","no_cell"]],
  ["FY2025 revenue grew 9.2% whereas gross margin was 27.9%.",["no_cell","no_cell"]],
  ["FY2025 revenue grew 9.2% and inventory fell 0.7%.",["same","same"]],
  ["FY2025 revenue was $912.0M, up 9.2%. FY2024 revenue was $835.3M.",["same","same","same"]],
] as const)("limits the growth rule to the whole sentence — %s",(text,expected)=>{
  expect(rows(text).map(f=>f.status)).toEqual(expected);
});
