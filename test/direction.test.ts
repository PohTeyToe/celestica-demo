import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company, Dataset } from "../src/model.ts";

const data: Dataset = JSON.parse(readFileSync(new URL("../data/sec-subset.json",import.meta.url),"utf8"));
function snapshot(ticker: string): Company {
  return JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8")).company;
}
const same = "same", wrong = "different", none = "no_cell";

// Review 8. Arista, Luminar and the ResMed inventory cells are in the
// saved annual statements, outside the four-company SEC subset.
it.each([
  ["MRCY","FY2025 revenue was $912.0M, down from $835.3M.",[none,none],'Give both amounts a fiscal year.'],
  ["MRCY","FY2025 revenue decreased from $835.3M to $912.0M.",[none,none],'Give both amounts a fiscal year.'],
  ["MRCY","FY2024 revenue grew from $973.9M to $835.3M.",[none,none],'Give both amounts a fiscal year.'],
  ["MRCY","FY2025 revenue was $912.0M, up from $973.9M in FY2023.",[wrong,same],"revenue fell from $973.9M in FY2023."],
  ["MRCY","FY2026 revenue was $983.6M, down from $835.3M in FY2024.",[wrong,same],"revenue rose from $835.3M in FY2024."],
  ["ANET","FY2025 revenue was $9.01B, down from $5.86B in FY2023.",[wrong,same],"revenue rose from $5.86B in FY2023."],
  ["ANET","FY2023 revenue was $5.86B, up from $7.00B in FY2024.",[none,none],"FY2024 comes after FY2023, so it can't be the starting year."],
  ["ENPH","FY2025 revenue was $1.47B, up from $2.29B in FY2023.",[wrong,same],"revenue fell from $2.29B in FY2023."],
  ["LAZR","FY2025 net loss was $366.3M, up from $571.3M in FY2023.",[wrong,same],"net loss fell from $571.3M in FY2023."],
  ["RMD","FY2026 inventory was $945.8M, down from $822.3M in FY2024.",[wrong,same],"inventory rose from $822.3M in FY2024."],
] as const)("%s checks both sides of the reviewed move — %s",(ticker,text,statuses,reason)=>{
  const {figures,summary} = checkDraft(text,snapshot(ticker));
  expect(figures.map(f=>f.status)).toEqual(statuses);
  for (const f of figures) {
    if (f.status !== same) expect(f.description).toContain(reason);
    if (f.status === wrong) expect(f.description).toContain(`Wrong direction. ${f.raw} matches the filing, but`);
    if (f.status === none) expect(f.cell).toBeUndefined();
  }
  expect(summary.different).toBe(statuses[0] === none ? 0 : 1);
});

// Literal amounts and outcomes from data/sec-subset.json. Each company's
// last year rose from its immediate predecessor. Enphase fell over two years.
const series = [
  ["MRCY",2026,"$983.6M",2025,"$912.0M",2024,"$835.3M",same,wrong],
  ["ENPH",2025,"$1.47B",2024,"$1.33B",2023,"$2.29B",wrong,same],
  ["FORM",2025,"$785.0M",2024,"$763.6M",2023,"$663.1M",same,wrong],
  ["RMD",2026,"$5.65B",2025,"$5.15B",2024,"$4.69B",same,wrong],
] as const;
for (const [ticker,year,x,prior,y,first,z,upAcrossGap,downAcrossGap] of series) {
  const company = data.companies.find(c=>c.ticker===ticker)!;
  const lead = `FY${year} revenue was ${x}`;
  const latest = `${x} in FY${year}`, previous = `${y} in FY${prior}`, oldest = `${z} in FY${first}`;
  it.each([
    [`${lead}, up from ${previous}.`,[same,same]],
    [`${lead}, down from ${previous}.`,[wrong,same]],
    [`Revenue increased from ${previous} to ${latest}.`,[same,same]],
    [`Revenue decreased from ${previous} to ${latest}.`,[same,wrong]],
    [`FY${year} revenue climbed from ${previous} to ${x}.`,[same,same]],
    [`FY${year} revenue dropped from ${previous} to ${x}.`,[same,wrong]],
    [`Revenue grew from ${oldest} to ${latest}.`,[same,upAcrossGap]],
    [`Revenue fell from ${oldest} to ${latest}.`,[same,downAcrossGap]],
    [`Revenue rose to ${latest} from ${oldest}.`,[upAcrossGap,same]],
    [`Revenue declined to ${latest} from ${oldest}.`,[downAcrossGap,same]],
    [`Revenue was ${oldest}, up from ${latest}.`,[none,none],`No cell. FY${year} comes after FY${first}, so it can't be the starting year.`],
    [`Revenue was ${oldest}, down from ${latest}.`,[none,none],`No cell. FY${year} comes after FY${first}, so it can't be the starting year.`],
    [`Revenue was ${x}, up from ${previous}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`${lead}, down from ${y}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`Revenue was ${x}, down from ${z}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`Revenue increased from ${y} to ${latest}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`Revenue fell from ${oldest} to ${x}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`Revenue rose from ${z} to ${x}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`Revenue fell to ${latest} from ${z}.`,[none,none],"No cell. Give both amounts a fiscal year."],
    [`${lead}, down from ${previous}, compared with ${oldest}.`,[none,none,none]],
    [`${lead}, up from ${y}, compared with ${oldest}.`,[none,none,none]],
    [`${lead}, compared with ${previous}, up from ${z}.`,[none,none,none]],
    [`Revenue was ${oldest}, and FY${prior} revenue was ${y}, and FY${year} revenue fell to ${x}.`,[none,none,none]],
    [`Revenue was ${previous}, down from ${latest}, versus ${oldest}.`,[none,none,none]],
  ] as const)(ticker+" checks the written endpoints — %s",(draft,statuses,reason?: string)=>{
    const {figures} = checkDraft(draft,company);
    expect(figures.map(f=>f.status)).toEqual(statuses);
    for (const f of figures) {
      if (f.status === none) {
        if (reason) expect(f.description).toBe(reason);
        else expect(f.description).toContain("only in a sentence with one move.");
        expect(f.cell).toBeUndefined();
      }
      if (f.status === wrong) expect(f.description).toContain("Wrong direction.");
    }
  });
}

const mercury = data.companies.find(c=>c.ticker==="MRCY")!;
it.each([
  ["FY2026 revenue was $983.6M, down from $912.0M in FY2025, down from $835.3M in FY2024.",[none,none,none]],
  ["FY2026 revenue was $983.6M, up from $912.0M in FY2025, down from $835.3M in FY2024.",[none,none,none]],
  ["FY2025 revenue was $912.0M, up from $835.3M, and FY2025 net loss was $37.9M.",[none,none,none]],
  ["FY2026 revenue was $983.6M, down 7.9% from $912.0M in FY2025.",[none,none,none]],
  ["FY2025 revenue dropped 9.2% from $835.3M in FY2024 to $912.0M.",[none,none,none]],
  ["FY2026 net loss fell to $29.7M from $137.6M in FY2024.",[same,same]],
  ["FY2026 net loss rose to $29.7M from $137.6M in FY2024.",[wrong,same]],
  ["FY2026 net income rose to -$29.7M from -$137.6M in FY2024.",[same,same]],
  ["FY2026 revenue was $970M, down from $835.3M in FY2024.",[wrong,same]],
  ["FY2026 revenue was $983.6M, down from $996M in FY2024.",[wrong,wrong]],
  ["FY2026 revenue was $983.6M, down from $983.6M in FY2026.",[none,none]],
  ["FY2025 revenue fell to $912.0M.",[wrong]],
  ["FY2025 revenue grew 9.2% to $912.0M.",[same,same]],
  ["FY2025 revenue fell 9.2% to $912.0M.",[wrong,same]],
  ["FY2025 revenue fell to $912.0M and FY2024 revenue was $835.3M.",[none,none]],
  ["FY2025 revenue fell to $912.0M, compared with $835.3M in FY2024.",[none,none]],
  ["FY2024 revenue was $835.3M, FY2025 revenue fell to $912.0M, and FY2026 revenue was $983.6M.",[none,none,none]],
] as const)("handles loss signs, multiple links and independent amounts — %s",(draft,statuses)=>{
  expect(checkDraft(draft,mercury).figures.map(f=>f.status)).toEqual(statuses);
});

it.each([
  ["FY2025 revenue was $912.0M. Net loss was $37.9M.",[same,none]],
  ["Revenue was $983.6M. FY2025 net loss was $37.9M.",[none,same]],
  ["Revenue was $983.6M, up 7.9%. Net loss was $29.7M.",[same,same,same]],
  ["Revenue was $983.6M, up 7.9%. Fiscal year 2025.",[none,none]],
  ["Fiscal 2025. Revenue was $983.6M.",[none]],
  ["FY 2025. Revenue was $983.6M.",[none]],
  ["Revenue was $912.0M for the year ended June 27, 2025. Net loss was $29.7M.",[same,none]],
  ["FY2025 revenue was $912.0M and net loss was $37.9M.",[same,same]],
] as const)("defaults only when the whole draft is undated — %s",(draft,statuses)=>{
  const {figures} = checkDraft(draft,mercury);
  expect(figures.map(f=>f.status)).toEqual(statuses);
  for (const f of figures) {
    if (f.status === none) expect(f.description).toBe("No cell. No fiscal year in this sentence.");
  }
});

it.each([
  ["CLS","Celestica","Celestica","$12.39B"],
  ["MRCY","Mercury Systems","Mercury","$912.0M"],
  ["ANET","Arista Networks","Arista","$9.01B"],
  ["ENPH","Enphase Energy","Enphase","$1.47B"],
  ["FORM","FormFactor","FormFactor","$785.0M"],
  ["RMD","ResMed","ResMed","$5.15B"],
  ["LAZR","Luminar Technologies","Luminar","$66.0M"],
])("accepts only the selected issuer's names and possessives — %s",(ticker,full,short,amount)=>{
  const company = snapshot(ticker);
  const other = ticker === "ANET" ? mercury : snapshot("ANET");
  for (const name of new Set([company.legalName,full,short,ticker])) {
    for (const ending of ["","'s","’s"]) {
      const draft = `${name}${ending} FY2025 revenue was ${amount}.`;
      expect(checkDraft(draft,company).figures,draft).toMatchObject([{status:same,cell:{fiscalYear:2025}}]);
      expect(checkDraft(draft,other).figures,draft).toMatchObject([{status:none}]);
    }
  }
});
