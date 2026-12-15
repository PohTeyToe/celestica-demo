import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company, Dataset } from "../src/model.ts";

const data: Dataset = JSON.parse(readFileSync(new URL("../data/sec-subset.json",import.meta.url),"utf8"));

function blocked(c: Company, text: string, word: string, count: number, reason?: string) {
  const {figures,summary} = checkDraft(text,c);
  expect(summary).toMatchObject({figures:count,same:0,different:0,no_cell:count});
  expect(summary.unread).toBeGreaterThan(0);
  for (const f of figures) {
    expect(f.status).toBe("no_cell");
    expect(f.description).toBe(reason ?? `No cell. I check "${word}" only in a sentence with one move.`);
    expect(f.cell).toBeUndefined();
    expect(f.fiscalYear).toBeUndefined();
    expect(text.slice(f.start,f.end)).toBe(f.raw);
  }
}

// All sixteen flagged drafts in review 9, in report order.
it.each([
  ["MRCY","FY2025 revenue was $912.0M, up from $835.3M in FY2024 and $973.9M in FY2023.","up",3],
  ["MRCY","FY2025 revenue rose to $912.0M and FY2026 revenue was $983.6M.","rose",2],
  ["MRCY","FY2025 revenue fell to $912.0M and FY2026 revenue was $983.6M.","fell",2],
  ["MRCY","FY2025 revenue fell to $912.0M, and FY2026 gross margin rose to 28.6%.","fell",2],
  ["MRCY","In FY2025, revenue fell to $912.0M while net loss was $37.9M.","fell",2],
  ["MRCY","FY2025 revenue fell to $912.0M while FY2025 net loss was $37.9M.","fell",2],
  ["MRCY","FY2025 revenue was $912.0M, down from $983.6M in FY2026.","down",2,"No cell. FY2026 comes after FY2025, so it can't be the starting year."],
  ["MRCY","FY2025 revenue was $912.0M, up from $983.6M in FY2026.","up",2,"No cell. FY2026 comes after FY2025, so it can't be the starting year."],
  ["RMD","FY2025 revenue rose to $5.15B and FY2026 revenue was $5.65B.","rose",2],
  ["RMD","FY2025 net income fell to $1.40B, and FY2026 capex was $156.3M.","fell",2],
  ["ANET","FY2024 revenue rose to $7.00B, and FY2024 inventory rose to $1.83B.","rose",2],
  ["FORM","FY2025 revenue grew to $785.0M, and FY2025 capex fell to $103.7M.","grew",2],
  ["MRCY","FY2025 revenue fell to $912.0M, versus FY2024 gross margin of 23.5%.","fell",2],
  ["MRCY","FY2024 revenue rose to $835.3M and FY2026 revenue was $983.6M.","rose",2],
  ["ENPH","FY2024 revenue rose to $1.33B, and FY2025 operating income was $157.5M.","rose",2],
  ["ANET","FY2025 inventory fell to $2.25B whereas FY2025 revenue was $9.01B.","fell",2],
] as const)("%s rejects the entire reviewed sentence — %s",(ticker,text,word,count,reason?: string)=>{
  const c = JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8")).company;
  blocked(c,text,word,count,reason);
});

// Literal levels, absolute rates and directions from the SEC subset.
// Negative income moves up when the loss gets smaller.
const rise = ["rose","fell","up","down"] as const;
const fall = ["fell","rose","down","up"] as const;
const series = [
  ["MRCY",2026,2025,"revenue","$983.6M","$912.0M","7.9%",rise],
  ["MRCY",2026,2025,"net income","-$29.7M","-$37.9M","21.7%",rise],
  ["MRCY",2026,2025,"operating income","$280K","-$19.6M","101.4%",rise],
  ["MRCY",2026,2025,"R&D","$59.7M","$67.6M","11.7%",fall],
  ["ENPH",2025,2024,"revenue","$1.47B","$1.33B","10.7%",rise],
  ["ENPH",2025,2024,"net income","$172.1M","$102.7M","67.7%",rise],
  ["ENPH",2025,2024,"operating income","$157.5M","$77.3M","103.8%",rise],
  ["ENPH",2025,2024,"R&D","$189.1M","$201.3M","6.1%",fall],
  ["FORM",2025,2024,"revenue","$785.0M","$763.6M","2.8%",rise],
  ["FORM",2025,2024,"net income","$54.4M","$69.6M","21.9%",fall],
  ["FORM",2025,2024,"operating income","$57.1M","$64.8M","11.9%",fall],
  ["FORM",2025,2024,"R&D","$115.7M","$121.9M","5.1%",fall],
  ["RMD",2026,2025,"revenue","$5.65B","$5.15B","9.9%",rise],
  ["RMD",2026,2025,"net income","$1.52B","$1.40B","8.8%",rise],
  ["RMD",2026,2025,"operating income","$1.89B","$1.69B","11.9%",rise],
  ["RMD",2026,2025,"R&D","$378.3M","$331.3M","14.2%",rise],
] as const;

for (const [ticker,n,prior,metric,x,y,rate,[verb,opposite,trend,reverse]] of series) {
  const c = data.companies.find(c=>c.ticker===ticker)!;
  const subject = `FY${n} ${metric}`;
  const latest = `${x} in FY${n}`, base = `${y} in FY${prior}`;
  const d1 = `${subject} ${verb} to ${x}`;
  const d2 = `${subject} was ${x}, ${trend} from ${base}`;
  const g1 = `${subject} ${verb} ${rate} to ${x}`;
  const g2 = `${subject} was ${x}, ${trend} ${rate} from FY${prior}`;
  const good = ["same",n], bad = ["different",n], earlier = ["same",prior];
  it.each([
    [d1,[good]],
    [`${subject} ${opposite} to ${x}`,[bad]],
    [d2,[good,earlier]],
    [`${subject} was ${x}, ${reverse} from ${base}`,[bad,earlier]],
    [`${metric} ${verb} from ${base} to ${latest}`,[earlier,good]],
    [`${metric} ${opposite} from ${base} to ${latest}`,[earlier,bad]],
    [g1,[good,good]],
    [`${subject} ${opposite} ${rate} to ${x}`,[bad,good]],
    [g2,[good,good]],
    [`${subject} was ${x}, ${reverse} ${rate} from FY${prior}`,[good,bad]],
    [`${subject} ${verb} ${rate} vs FY${prior}`,[good]],
    [`${subject} ${opposite} ${rate} versus FY${prior}`,[bad]],
  ] as const)(ticker+" checks a single move — %s",(text,expected)=>{
    const {figures} = checkDraft(text+".",c);
    expect(figures.map(f=>[f.status,f.cell?.fiscalYear])).toEqual(expected);
    for (const f of figures) {
      if (f.status === "different" && f.cell?.unit === "USD") {
        expect(f.description).toContain(`Wrong direction. ${x} matches the filing, but`);
        expect(f.description).toContain(`${verb} from ${y} in FY${prior}.`);
      }
    }
  });

  it.each([
    [`${d1} in FY${prior}`,verb,1,`No cell. I don't read "in FY${prior}".`],
    [`${d1}, with gross margin of 27.9%`,verb,2],
    [`${d1} and FY${prior} ${metric} was ${y}`,verb,2],
    [`${d1} while FY${prior} ${metric} was ${y}`,verb,2],
    [`${d2} and ${x} in FY${n}`,trend,3],
    [`${d2}, ${trend} ${rate}`,trend,3],
    [`${d2}, whereas gross margin rose to 27.9%`,trend,3],
    [`FY${prior} ${metric} was ${y}, ${reverse} from ${latest}`,reverse,2,`No cell. FY${n} comes after FY${prior}, so it can't be the starting year.`],
    [`${g1} from ${base}`,verb,3],
    [`${g1} in FY${prior}`,verb,2],
    [`${g2} and gross margin was 27.9%`,trend,3],
    [`Gross margin was 27.9%, and ${d1}`,verb,2],
    [`${subject} ${verb} ${rate} versus FY${n+1}`,verb,1,`No cell. FY${n+1} comes after FY${n}, so it can't be the starting year.`],
    [`${subject} ${verb} ${rate} over FY${prior-1}`,verb,1,`No cell. FY${n} growth uses FY${prior}. You gave FY${prior-1}.`],
  ] as const)(ticker+" rejects an extra claim or date — %s",(text,word,count,reason?: string)=>blocked(c,text+".",word,count,reason));
}

const mercury = data.companies.find(c=>c.ticker==="MRCY")!;
it.each(["from","over","vs","vs.","versus"])("reads a named growth base after %s",join=>{
  const text = `FY2025 revenue growth was 9.2% ${join} FY`;
  expect(checkDraft(text+"2024.",mercury).figures).toMatchObject([{status:"same",cell:{label:"Revenue growth",fiscalYear:2025}}]);
  expect(checkDraft(text+"2023.",mercury).figures).toMatchObject([{status:"no_cell"}]);
});

it.each([
  ["Hi Rose,\nI saw that Mercury's FY2025 revenue rose to $912.0M.",["same"]],
  ["Hi Mercury, I noticed that your FY2025 revenue grew 9.2% vs. FY2024.",["same"]],
  ["FY2025 revenue rose to $912.0M. FY2026 gross margin rose to 28.6%.",["same","same"]],
  ["FY2025 revenue fell to $912.0M. FY2026 gross margin rose to 28.6%.",["different","same"]],
  ["Revenue rose to $983.6M.",["same"]],
  ["Revenue fell to $983.6M.",["different"]],
  ["Revenue rose to $983.6M. FY2025 revenue was $912.0M.",["no_cell","same"]],
  ["FY2025 research and development fell to $67.6M.",["same"]],
  ["FY2025 revenue was $912.0M and net loss was $37.9M.",["same","same"]],
  ["FY2025 revenue was $912.0M, compared with $835.3M in FY2024.",["same","same"]],
] as const)("respects the sentence boundary — %s",(text,expected)=>{
  expect(checkDraft(text,mercury).figures.map(f=>f.status)).toEqual(expected);
});

it.each([
  ["FY2025 revenue was $912.0M, up from $835.3M in FY2024 and rising.","up",2],
  ["FY2025 revenue was $912.0M and up 9.2%.","up",2],
  ["FY2025 revenue was $912.0M, up 9.2% from FY2024, compared with FY2023.","up",2],
  ["FY2025 revenue increased to $912.0M and another claim followed.","increased",1,"No cell. I don't read \"and another claim followed\"."],
  ["FY2025 revenue rose to 9.2%.","rose",1,"No cell. No matching unit for \"9.2%\"."],
  ["FY2025 revenue climbed to $912.0M in FY2026.","climbed",1,"No cell. I don't read \"in FY2026\"."],
  ["FY2025 revenue dropped to $912.0M, versus $835.3M in FY2024.","dropped",2],
  ["FY2025 revenue decreased from $912.0M in FY2025 to $835.3M.","decreased",2,"No cell. The starting year must come before FY2025."],
  ["Revenue declined from $983.6M in FY2026 to $912.0M in FY2025.","declined",2,"No cell. FY2026 comes after FY2025, so it can't be the starting year."],
  ["FY2025 revenue was $912.0M, an increase of 9.2% and net loss was $37.9M.","increase",3],
  ["FY2025 revenue was $912.0M, a decrease of 9.2% while inventory was $332.9M.","decrease",3],
  ["Hello Netflix, your FY2025 revenue grew 9.2%.","grew",1,"No cell. I don't read \"Netflix\"."],
  ["I saw that FY2025 deferred revenue grew 9.2%.","grew",1,"No cell. I don't read \"deferred revenue\"."],
  ["Your FY2025 revenue rose to CAD $912.0M.","rose",1],
  ["Your FY2025 revenue rose to $912.0M per share.","rose",1,"No cell. I don't read \"per share\"."],
] as const)("requires the entire sentence to fit — %s",(text,word,count,reason?: string)=>blocked(mercury,text,word,count,reason));
