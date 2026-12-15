import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

function snapshot(ticker: string): Company {
  return JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8")).company;
}

const same = (year: number) => ({status:"same",year});
const different = (year: number) => ({status:"different",year});
const none = {status:"no_cell",year:undefined};

// The 164 reviewed sentences in input order, with a literal outcome per figure.
function cases(ticker: string, examples: [string, (typeof none | ReturnType<typeof same>)[]][]) {
  const company = snapshot(ticker);
  it.each(examples)(ticker+" — %s",(text,expected)=>{
    const {figures} = checkDraft(text,company);
    expect(figures.map(f=>({status:f.status,year:f.cell?.fiscalYear}))).toEqual(expected);
  });
}

cases("MRCY",[
  ["FY2025 revenue was $912.0M, compared with $835.3M in FY2024, up 9.2%.",[same(2025), same(2024), none]],
  ["Revenue was $983.6M, up from $912.0M.",[none, none]],
  ["FY2025 revenue grew from $835.3M to $912.0M.",[none, none]],
  ["FY2025 revenue grew 9.2% from $835.3M to $912.0M.",[none, none, none]],
  ["Revenue grew 9.2% to $912.0M in FY2025.",[same(2025), same(2025)]],
  ["Revenue grew 7.9% to $983.6M.",[same(2026), same(2026)]],
  ["Revenue grew 9.2% to $912.0M.",[different(2026), different(2026)]],
  ["Revenue rose to $912.0M in FY2025 from $835.3M in FY2024.",[same(2025), same(2024)]],
  ["Revenue rose from $835.3M in FY2024 to $912.0M in FY2025.",[same(2024), same(2025)]],
  ["Revenue was $912.0M in FY2025 versus $835.3M in FY2024.",[same(2025), same(2024)]],
  ["Revenue was $912.0M in FY2025 vs. $835.3M the prior year.",[none, none]],
  ["Revenue was $912.0M in FY2025 against $835.3M in FY2024.",[same(2025), same(2024)]],
  ["In FY2025, revenue was $912.0M, up 9.2%.",[same(2025), same(2025)]],
  ["In FY2025, revenue was $912.0M, up 9.2% year over year.",[same(2025), same(2025)]],
  ["FY2025 revenue was $912.0M, up 9.2% from FY2024.",[same(2025), same(2025)]],
  ["FY2025 revenue was $912.0M, up 7.9%.",[same(2025), different(2025)]],
  ["Revenue was $912.0M in FY2025, up 9.2%.",[same(2025), same(2025)]],
  ["Revenue was $912.0M, up 9.2%.",[different(2026), different(2026)]],
  ["Revenue was $983.6M, up 7.9%.",[same(2026), same(2026)]],
  ["Revenue was $983.6M, up 7.9% year over year.",[same(2026), same(2026)]],
  ["Revenue was $983.6M, up 7.9% from FY2025.",[none, none]],
  ["Revenue was $983.6M, up 9.2% from FY2024.",[none, none]],
  ["Revenue was $983.6M, up 7.9% from FY2025, and net loss was $29.7M in FY2026.",[none, none, same(2026)]],
  ["Revenue was $983.6M, up 17.8% from FY2024, and net loss was $29.7M in FY2026.",[none, none, same(2026)]],
  ["Revenue was $912.0M, up 9.2% from FY2024, and gross margin was 27.9% in FY2025.",[none, none, same(2025)]],
  ["Revenue was $912.0M, up 9.2% from FY2023, and gross margin was 27.9% in FY2025.",[none, none, same(2025)]],
  ["Revenue grew 9.2% from FY2023, and gross margin was 27.9% in FY2025.",[none, same(2025)]],
  ["Revenue was up 9.2% and gross margin was 27.9% in FY2025.",[none, none]],
  ["Revenue grew 9.2% and gross margin was 27.9% in FY2025.",[none, same(2025)]],
  ["Revenue was $912.0M and gross margin was 27.9% in FY2025.",[same(2025), same(2025)]],
  ["Revenue was $912.0M and $835.3M in FY2024.",[none, same(2024)]],
  ["Revenue was $912.0M, and net loss was $37.9M in FY2025.",[same(2025), same(2025)]],
  ["In FY2025, revenue was $912.0M and net loss was $37.9M.",[same(2025), same(2025)]],
  ["FY2025 revenue was $912.0M and FY2024 revenue was $835.3M.",[same(2025), same(2024)]],
  ["FY2025 revenue was $912.0M and revenue was $835.3M in FY2024.",[same(2025), same(2024)]],
  ["FY2025 revenue was $912.0M, and $835.3M a year earlier.",[none, none]],
  ["Revenue was $912.0M in FY2025 and $983.6M in FY2026.",[same(2025), same(2026)]],
  ["Revenue was $912.0M in FY2025 and $983.6M.",[none, none]],
  ["Revenue was $912.0M in FY2025, up from $835.3M.",[none, none]],
  ["Revenue was $912.0M in FY2025, up from $835.3M in FY2024.",[same(2025), same(2024)]],
  ["Revenue was $912.0M in FY2025, down from $835.3M in FY2024.",[different(2025), same(2024)]],
  ["Revenue was $983.6M, up from $912.0M in FY2025.",[none, none]],
  ["Revenue was $983.6M, up from $912.0M in FY2025, up 7.9%.",[none, none, none]],
  ["Revenue was $983.6M, down from $912.0M in FY2025.",[none, none]],
  ["Revenue was $912.0M, up from $835.3M in FY2024.",[none, none]],
  ["Revenue was $835.3M in FY2024, then $912.0M.",[none, none]],
  ["Revenue went from $835.3M in FY2024 to $912.0M in FY2025.",[none, none]],
  ["FY2025 revenue of $912.0M was up from $835.3M.",[none, none]],
  ["FY2025 revenue of $912.0M was up from FY2024's $835.3M.",[none, none]],
  ["Revenue was $912.0M in fiscal 2025, compared to $835.3M in fiscal 2024.",[same(2025), same(2024)]],
  ["Revenue was $912.0M in fiscal 2025, compared to $835.3M in fiscal 2025.",[none, none]],
  ["Revenue was $912.0M, compared to $835.3M in fiscal 2024, and $983.6M in fiscal 2026.",[none, same(2024), same(2026)]],
  ["FY2025 revenue was $912.0M versus $835.3M, up 9.2%.",[same(2025), none, none]],
  ["FY2024 revenue was $835.3M versus $912.0M in FY2025.",[same(2024), same(2025)]],
  ["FY2026 revenue was $983.6M, compared with $912.0M in FY2025 and $835.3M in FY2024.",[same(2026), same(2025), same(2024)]],
  ["FY2025 revenue was $912.0M, from $835.3M in FY2024.",[same(2025), same(2024)]],
  ["Revenue grew from $835.3M to $912.0M in FY2025.",[none, none]],
  ["Revenue grew from $835.3M in FY2024 to $912.0M.",[none, none]],
  ["Revenue grew 9.2% in FY2025 to $912.0M.",[same(2025), same(2025)]],
  ["Revenue grew 9.2% in FY2025, to $912.0M.",[same(2025), same(2025)]],
  ["FY2025 revenue grew 9.2% to $912.0M, and gross margin rose to 27.9%.",[same(2025), same(2025), same(2025)]],
  ["FY2025 revenue grew 9.2% to $912.0M, and gross margin was 28.6% in FY2026.",[none, same(2025), same(2026)]],
  ["Gross margin was 28.6%, up from 27.9% in FY2025.",[none, none]],
  ["Gross margin was 27.9%, up from 23.5% in FY2024.",[none, none]],
  ["Gross margin rose to 28.6% from 27.9% in FY2025.",[none, none]],
  ["Gross margin was 27.9% in FY2025, up from 23.5%.",[none, none]],
  ["Gross margin was 28.6%, up 0.7 points.",[none, none]],
  ["Net loss was $29.7M, down from $37.9M in FY2025.",[none, none]],
  ["Net loss was $29.7M, up from $37.9M in FY2025.",[none, none]],
  ["Net loss narrowed to $29.7M from $37.9M in FY2025.",[none, none]],
  ["FY2025 net loss was $37.9M, compared with a net loss of $137.6M in FY2024.",[same(2025), same(2024)]],
  ["In Q4 FY2025, revenue was $912.0M.",[none]],
  ["FY2025 Q4 revenue was $912.0M.",[none]],
  ["Revenue was $912.0M in the fourth quarter of FY2025.",[none]],
  ["Revenue was $912.0M last year, up from $835.3M in FY2024.",[none, none]],
  ["Revenue was $912.0M for the year ended June 27, 2025.",[same(2025)]],
  ["Revenue was $983.6M in the latest year, up 7.9%.",[none, none]],
  ["Revenue in FY2025 and FY2026 was $912.0M and $983.6M.",[none, none]],
  ["Revenue of $912.0M and $983.6M in FY2025 and FY2026.",[none, none]],
  ["I saw that revenue was $983.6M, up from $912.0M.",[none, none]],
  ["I saw that FY2025 revenue was $912.0M, compared with $835.3M in FY2024, up 9.2%.",[same(2025), same(2024), none]],
  ["Mercury's revenue was $983.6M, up from $912.0M in FY2025, while net loss was $29.7M.",[none, none, none]],
  ["Mercury's revenue was $983.6M, while net loss was $29.7M in FY2026.",[none, same(2026)]],
  ["Mercury's revenue was $983.6M while gross margin was 28.6%.",[none, none]],
  ["Revenue was $983.6M, up 7.9%, and gross margin was 28.6%.",[same(2026), same(2026), same(2026)]],
  ["Hello Netflix, your FY2025 revenue was $912.0M.",[none]],
  ["Deferred revenue was $912.0M in FY2025.",[none]],
  ["FY2025 revenue was CAD 912.0M.",[none]],
  ["FY2025 revenue was $912.0M CAD.",[none]],
  ["FY2025 revenue was EUR 912.0M.",[none]],
  ["FY2025 revenue was €912.0M.",[none]],
  ["FY2025 revenue was at least $912.0M.",[none]],
  ["FY2025 revenue was up to $912.0M.",[none]],
  ["FY2025 revenue was about $913.0M.",[different(2025)]],
  ["FY2025 revenue was about $912M.",[same(2025)]],
  ["Revenue rose 9.2% from $835.3M to $912.0M in FY2025.",[none, none, none]],
  ["Revenue rose 9.2% from $835.3M in FY2024 to $912.0M in FY2025.",[none, same(2024), same(2025)]],
  ["In FY2025, revenue was $912.0M, up from $835.3M, and gross margin was 27.9%.",[none, none, none]],
  ["FY2025 revenue was $912.0M versus $835.3M in FY2024 and gross margin was 27.9%.",[same(2025), same(2024), none]],
  ["FY2025 revenue was $912.0M versus FY2024 revenue of $835.3M.",[same(2025), same(2024)]],
  ["Revenue was $912.0M, up 9.2% on the year, and gross margin was 27.9% in FY2025.",[same(2025), none, same(2025)]],
  ["Revenue was $912.0M, up 9.2% over the prior year, and net loss was $37.9M in FY2025.",[same(2025), none, same(2025)]],
  ["Revenue was $983.6M, up 9.2% year over year, and net loss was $29.7M in FY2026.",[same(2026), none, same(2026)]],
  ["Gross margin rose to 28.6% from 23.5% in FY2024.",[none, none]],
  ["Revenue was $983.6M, up 17.8% from FY2024.",[none, none]],
  ["Revenue rose to $983.6M from $835.3M in FY2024.",[none, none]],
  ["FY2026 revenue was $983.6M, up from $835.3M in FY2024.",[same(2026), same(2024)]],
  ["FY2026 revenue was $983.6M, up 7.9%, and gross margin was 28.6%.",[same(2026), same(2026), same(2026)]],
  ["Revenue was $912.0M, up 9.2%, and gross margin was 27.9% in FY2025.",[same(2025), none, same(2025)]],
  ["Revenue was $912.0M, up 9.2% from FY2024, in FY2025.",[none, none]],
  ["Revenue was $983.6M, up from $912.0M a year earlier.",[none, none]],
  ["Net loss was $29.7M, compared with $37.9M in FY2025.",[none, same(2025)]],
  ["Net loss was $29.7M in FY2026, down from $37.9M.",[none, none]],
]);

cases("CLS",[
  ["FY2025 revenue was $12.39B, compared with $9.65B in FY2024, up 28.5%.",[same(2025), same(2024), none]],
  ["Revenue was $12.39B, up from $9.65B.",[none, none]],
  ["Revenue was $12.39B, down from $9.65B in FY2024.",[none, none]],
  ["Revenue was $9.65B, up from $9.65B in FY2024.",[none, none]],
  ["Revenue was $12.39B, up 28.5% from FY2023, and net income was $832.5M in FY2025.",[none, none, same(2025)]],
  ["Revenue was $12.39B, up 28.5% from FY2022, and gross margin was 12.1% in FY2025.",[none, none, same(2025)]],
  ["Revenue was $12.39B, up 28.5%, and net income was $832.5M in FY2025.",[same(2025), none, same(2025)]],
  ["Revenue was $12.39B, up 28.5%.",[same(2025), same(2025)]],
  ["Revenue grew 28.5% to $12.39B.",[same(2025), same(2025)]],
  ["Revenue grew 28.5% from $9.65B to $12.39B.",[none, none, none]],
  ["FY2025 revenue grew 28.5% from $9.65B to $12.39B.",[none, none, none]],
  ["Celestica's FY2025 revenue was $12.39B versus $9.65B in FY2024.",[same(2025), same(2024)]],
  ["Celestica's revenue was $12.39B in FY2025 vs $9.65B in FY2024.",[same(2025), same(2024)]],
  ["Celestica's revenue was $12.39B in FY2025 vs. $9.65B in FY2024.",[same(2025), same(2024)]],
  ["Celestica's revenue was $12.39B, vs. $9.65B in FY2024.",[none, same(2024)]],
  ["Net income was $832.5M, up from $428.0M in FY2024.",[none, none]],
  ["Net income was $832.5M, down from $428.0M in FY2024.",[none, none]],
  ["Net income was $428.0M, down from $832.5M in FY2025.",[none, none]],
  ["Net income rose to $832.5M from $428.0M in FY2024.",[none, none]],
  ["Net income fell to $832.5M from $428.0M in FY2024.",[none, none]],
  ["Net income was $832.5M in FY2025, up 94.5%.",[same(2025), same(2025)]],
  ["Net income was $832.5M, up 94.5% from FY2024, and operating income was $1.04B in FY2025.",[none, none, same(2025)]],
  ["Net income was $832.5M, up 50% from FY2024, and operating income was $1.04B in FY2025.",[none, none, same(2025)]],
  ["Net income was $832.5M, down 94.5% from FY2024, and operating income was $1.04B in FY2025.",[none, none, same(2025)]],
  ["Gross margin was 12.1%, up from 10.7% in FY2024.",[none, none]],
  ["Gross margin was 12.1%, down from 10.7% in FY2024.",[none, none]],
  ["Gross margin rose to 12.1% from 10.7% in FY2024.",[none, none]],
  ["Gross margin fell to 12.1% from 10.7% in FY2024.",[none, none]],
  ["In FY2025 revenue was $12.39B and net income was $832.5M.",[same(2025), same(2025)]],
  ["FY2025 revenue and net income were $12.39B and $832.5M.",[none, none]],
  ["Revenue was $12.39B and net income was $832.5M in FY2025.",[same(2025), same(2025)]],
  ["Revenue was $12.39B in FY2025 and net income was $832.5M.",[same(2025), same(2025)]],
  ["Revenue was about $12.4B in FY2025, up from roughly $9.6B in FY2024.",[same(2025), same(2024)]],
  ["Revenue was about $12.4B, up from about $9.6B in FY2024.",[none, none]],
  ["Revenue was ~$12.4B, up roughly 28% from FY2024, and net income was $832.5M in FY2025.",[none, none, same(2025)]],
  ["Revenue was ~$12.4B, up roughly 29% from FY2024, and net income was $832.5M in FY2025.",[none, none, same(2025)]],
  ["Operating income was $1.04B, up from $599.3M in FY2024.",[none, none]],
  ["Operating income was $1.04B, compared with $599.3M in FY2024.",[none, same(2024)]],
  ["Operating income was $1.04B in FY2025, compared with $599.3M.",[same(2025), none]],
  ["Revenue was $12.39B in FY2025 against $9.65B in FY2024.",[same(2025), same(2024)]],
  ["Revenue was $12.39B for FY2025, up from $9.65B for FY2024.",[same(2025), same(2024)]],
  ["CLS revenue was $12.39B, up from $9.65B in fiscal 2024.",[none, none]],
  ["Hello Celestica, your revenue was $12.39B, up from $9.65B in FY2024.",[none, none]],
  ["I noticed revenue was $12.39B, down from $9.65B in FY2024.",[none, none]],
  ["Revenue was $12.39B (up from $9.65B in FY2024).",[none, none]],
  ["Revenue was $12.39B; up from $9.65B in FY2024.",[none, none]],
  ["Revenue was $12.39B in FY2025, up from $9.65B in FY2024, and capex was $201.2M.",[same(2025), same(2024), none]],
  ["Capex was $201.2M, up from $170.9M in FY2024.",[none, none]],
  ["Capex was $201.2M, down from $170.9M in FY2024.",[none, none]],
  ["Inventory was $2.19B, up from $1.76B in FY2024.",[none, none]],
  ["R&D was $118.2M, up 51.5% from FY2024, and capex was $201.2M in FY2025.",[none, none, same(2025)]],
]);

// Each filing rose between these years. Mercury's net loss narrowed, so
// signed net income rose too. Exercise both word orders and missing dates.
const levels = [
  ["MRCY","revenue","$983.6M",2026,"$912.0M",2025],
  ["MRCY","net income","-$29.7M",2026,"-$37.9M",2025],
  ["MRCY","gross margin","28.6%",2026,"27.9%",2025],
  ["CLS","revenue","$12.39B",2025,"$9.65B",2024],
  ["CLS","net income","$832.5M",2025,"$428.0M",2024],
  ["CLS","gross margin","12.1%",2025,"10.7%",2024],
] as const;
for (const [ticker,metric,value,year,base,prior] of levels) {
  const lead = `Your ${metric} was ${value}`;
  const current = `${value} in FY${year}`;
  const previous = `${base} in FY${prior}`;
  cases(ticker,[
    [`${lead}, down from ${previous}.`,[none,none]],
    [`${lead} in FY${year}, down from ${base}.`,[none,none]],
    [`${lead}, down from ${base}.`,[none,none]],
    [`${lead}, versus ${previous}.`,[none,same(prior)]],
    [`${lead} in FY${year} vs ${base}.`,[same(year),none]],
    [`${lead}, compared with ${base}.`,[none,none]],
    [`${lead} against ${previous}.`,[none,same(prior)]],
    [`${lead}, while FY${prior} ${metric} was ${base}.`,[none,same(prior)]],
    [`${lead} in FY${year}, whereas ${metric} was ${base}.`,[same(year),none]],
    [`Your ${metric} fell to ${value} from ${previous}.`,[none,none]],
    [`Your ${metric} rose from ${previous} to ${value}.`,[none,none]],
    [`Your ${metric} fell from ${base} to ${current}.`,[none,none]],
    [`Your ${metric} fell from ${previous} to ${current}.`,[same(prior),different(year)]],
    [`Your ${metric} grew from ${previous} to ${current}.`,[same(prior),same(year)]],
    [`Your ${metric} declined to ${current} from ${previous}.`,[different(year),same(prior)]],
    [`Your ${metric} rose to ${current} from ${previous}.`,[same(year),same(prior)]],
    [`${lead} in FY${year}, up from ${previous}.`,[same(year),same(prior)]],
    [`${lead} in FY${year}, down from ${previous}.`,[different(year),same(prior)]],
  ]);
  it(`${ticker} explains the filing direction for ${metric} on the later row`,()=>{
    const [later,earlier] = checkDraft(`FY${year} ${metric} was ${value}, down from ${previous}.`,snapshot(ticker)).figures;
    expect(later.status).toBe("different");
    expect(later.description).toContain(`Wrong direction. ${value} matches the filing, but ${metric} rose from ${base} in FY${prior}.`);
    expect(earlier.status).toBe("same");
  });
}

it("compares the two years given, even with a gap",()=>{
  const [current,base] = checkDraft("FY2026 revenue was $983.6M, down from $835.3M in FY2024.",snapshot("MRCY")).figures;
  expect(current.status).toBe("different");
  expect(current.description).toContain("Wrong direction. $983.6M matches the filing, but revenue rose from $835.3M in FY2024.");
  expect(base).toMatchObject({status:"same",fiscalYear:2024});
});

it.each([
  ["FY2026 revenue was $983.6M, down from 9.2% in FY2025.","No matching unit"],
  ["FY2026 revenue was $983.6M, down from $912.0M in FY2025 [FY2025, us-gaap:InventoryNet, 0001049521-25-000024].","No matching source"],
  ["FY2026 revenue was $983.6M, down from $912.0M in FY2010.","No filing data"],
])("requires two usable cells for a direction — %s",(text,reason)=>{
  const {figures} = checkDraft(text,snapshot("MRCY"));
  expect(figures.map(f=>f.status)).toEqual(["no_cell","no_cell"]);
  for (const f of figures) expect(f.description).toContain(reason);
});

it("names the latest filing on every undated row without a comparison",()=>{
  const result = checkDraft("Revenue was $983.6M, up 7.9%, and gross margin was 28.6%.",snapshot("MRCY"));
  expect(result.summary.same).toBe(3);
  for (const f of result.figures) expect(f.description).toContain("No year in the draft. Compared with the latest filed year, FY2026.");
});

cases("MRCY",[
  ["FY2025 revenue was $912.0M, while FY2026 revenue fell to $983.6M.",[same(2025),different(2026)]],
  ["FY2025 revenue was $912.0M and FY2026 revenue fell to $983.6M.",[same(2025),different(2026)]],
  ["FY2025 revenue was $912.0M, down from $983.6M in FY2026.",[same(2025),same(2026)]],
  ["FY2025 revenue was $912.0M, up 9.2% to $983.6M.",[none,none,none]],
  ["FY2026 net loss was $29.7M, up from $37.9M in FY2025.",[different(2026),same(2025)]],
  ["FY2026 net loss was $29.7M, down from $37.9M in FY2025.",[same(2026),same(2025)]],
]);
