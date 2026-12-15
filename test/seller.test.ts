import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

function snapshot(ticker: string): Company {
  return JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`, import.meta.url),"utf8")).company;
}
const mercury = snapshot("MRCY");
const rows = (text:string) => checkDraft(text,mercury).figures;

it("compares the amount and change separately in a sales email", () => {
  const draft = "Hi Sam,\nI saw Mercury's FY2025 revenue came in at $989M, up 18% on the year. Congrats on the quarter.";
  const result = rows(draft);
  expect(result).toMatchObject([
    {raw:"$989M",status:"different",cell:{label:"Revenue",value:912020000}},
    {raw:"18%",status:"different",cell:{label:"Revenue growth",display:"9.2%"}},
  ]);
  expect(result[0].description).toMatch(/^Different, filing says \$912.0M · Mercury Systems · FY2025/);
  expect(result[1].description).toMatch(/^Different, filing says 9.2% · Mercury Systems · FY2025/);
});
it("checks an explicit prior year and keeps the ordinary comparison short", () => {
  const result = rows("FY2025 revenue was $912.0M, up 9.2% from FY2024.");
  expect(result.map(r=>r.status)).toEqual(["same","same"]);
  expect(result.map(r=>r.description.split(" · ")[0])).toEqual(["Same as filing ($912.0M)","Same as filing (9.2%)"]);
  expect(result[1].cell?.inputs.map(f=>f.fiscalYear)).toEqual([2025,2024]);
});
it("shows the loss and keeps the shared year", () => {
  const result = rows("Mercury Systems reported FY2025 revenue of $912.0M and a net loss of $37.9M.");
  expect(result).toMatchObject([{status:"same"},{status:"same",cell:{value:-37904000,label:"Net income (loss)",fiscalYear:2025}}]);
  expect(result[1].description).toContain("a loss of $37.9M");
});

it.each([
  ["revenue","$912.0M","up","9.2%","Revenue"],
  ["gross profit","$254.5M","up","29.9%","Gross profit"],
  ["operating income","-$19.6M","up","86.7%","Operating income (loss)"],
  ["net income","-$37.9M","up","72.5%","Net income (loss)"],
  ["R&D","$67.6M","down","33.2%","R&D expense"],
  ["capital spending","$19.8M","down","42.3%","Capital spending"],
  ["inventory","$332.9M","down","0.7%","Inventory"],
])("compares direction and prior year for %s", (metric,amount,trend,rate,label) => {
  const prefix = "I noticed your FY2025 "+metric;
  const other = trend === "up" ? "down" : "up";
  for (const period of [""," from FY2024"," year over year"," on the year"," over the prior year"]) {
    const text = `${prefix} reached ${amount}, ${trend} ${rate}${period}.`;
    expect(rows(text),text).toMatchObject([
      {status:"same",cell:{label}}, {status:"same",cell:{label:label+" growth"}},
    ]);
    const mismatch = rows(`${prefix} reached ${amount}, ${other} ${rate}${period}.`);
    expect(mismatch.map(r=>r.status)).toEqual(["same","different"]);
    expect(mismatch[1].description).toContain(trend+" from FY2024");
  }
  for (const verb of ["grew","rose","fell","declined"]) {
    const correct = (verb === "grew" || verb === "rose") === (trend === "up");
    for (const phrase of [`${verb} ${rate}`,`${verb} to ${amount}`]) {
      const result = rows(`${prefix} ${phrase}.`);
      expect(result,phrase).toMatchObject([{status:correct ? "same" : "different"}]);
      if (!correct) {
        const word = phrase.endsWith(rate) ? trend : trend === "up" ? "rose" : "fell";
        expect(result[0].description).toContain(word+" from");
      }
    }
  }
});

it.each([
  ["MRCY","Mercury Systems","$912.0M","up","9.2%","a net loss","$37.9M","same"],
  ["CLS","Celestica","$12.39B","up","28.5%","net income","$832.5M","different"],
  ["ENPH","Enphase Energy","$1.47B","up","10.7%","net income","$172.1M","different"],
  ["RMD","ResMed","$5.15B","up","9.8%","net income","$1.40B","different"],
  ["FORM","FormFactor","$785.0M","up","2.8%","net income","$54.4M","different"],
  ["ANET","Arista Networks","$9.01B","up","28.6%","net income","$3.51B","different"],
  ["LAZR","Luminar","$66.0M","down","12.4%","a net loss","$366.3M","same"],
])("supports seller drafts for %s", (ticker,name,revenue,dir,rate,measure,income,lossResult) => {
  const c = snapshot(ticker);
  const drafts = [
    `Hi Sam,\nI saw ${name}'s FY2025 revenue came in at ${revenue}, ${dir} ${rate} on the year. Congrats on the quarter.`,
    `According to your 10-K, FY2025 revenue was ${revenue}, ${dir} ${rate} from FY2024.`,
    `${name} reported FY2025 revenue of ${revenue} and ${measure} of ${income}.`,
  ];
  for (const text of drafts) {
    const result = checkDraft(text,c);
    expect(result.figures.map(f=>f.status),text).toEqual(["same","same"]);
    expect(result.figures.map(f=>f.cell?.company)).toEqual([name,name]);
  }
  for (const text of [`${ticker} lost ${income} in FY2025.`,`Your FY2025 net loss was ${income}.`,`You reported a net loss of ${income} for FY2025.`]) {
    expect(checkDraft(text,c).figures,text).toMatchObject([{status:lossResult,cell:{label:"Net income (loss)"}}]);
  }
});
it.each([
  "I doubt Mercury's FY2025 revenue hit $912M.",
  "I saw Netflix's FY2025 revenue reached $912M.",
  "Hello Sam,\nI saw Mercury's FY2025 revenue will hit $912M.",
  "I noticed that your Q4 FY2025 revenue was $912M.",
  "FY2025 revenue did not reach $912M.",
  "FY2025 revenue was almost $912M.",
  "FY2025 revenue was $912M, roughly up 9.2%.",
  "FY2025 revenue was $912M, up as much as 9.2%.",
  "FY2025 revenue was $912M, up 9.2% in Q4.",
  "Mercury reported FY2025 revenue of $912M and a net loss per share of $37.9M.",
  "Hi Sam,\nMercury lost $37.9M CAD in FY2025.",
  "Per your annual report, FY2025 revenue came in at EUR $912M.",
  "Your FY2025 net loss was almost $37.9M.",
  "Congrats on your FY2025 product revenue of $912M.",
])("keeps unrecognised wording out of the comparison: %s", text => {
  expect(rows(text).map(f=>f.status)).toEqual(text.match(/[$%]/g)!.map(()=>"no_cell"));
});
it("rejects both numbers when annual growth uses a two-year base", () => {
  const blocked = {status:"no_cell",description:'No cell. I check "up" only in a sentence with one move.'};
  expect(rows("FY2025 revenue was $912M, up 9.2% from FY2023.")).toMatchObject([blocked,blocked]);
});
it("distinguishes a loss from unsigned income and a decline from growth", () => {
  expect(rows("FY2025 net income of $37.9M.")).toMatchObject([{status:"different",cell:{value:-37904000}}]);
  expect(rows("FY2025 revenue fell to $912.0M.")[0].description).toContain("Wrong direction. $912.0M matches the filing, but revenue rose from $835.3M in FY2024.");
  expect(rows("FY2025 net loss fell to $37.9M.")).toMatchObject([{status:"same"}]);
  expect(rows("FY2025 gross margin rose to 27.9%.")).toMatchObject([{status:"same"}]);
  expect(rows("FY2025 operating margin fell to -2.2%.")).toMatchObject([{status:"different"}]);
});

it("checks the direction of a comparison with a prior amount exactly once", () => {
  const correct = rows("FY2025 revenue was $912.0M, up from $835.3M in FY2024.");
  expect(correct).toMatchObject([{status:"same",fiscalYear:2025},{status:"same",fiscalYear:2024}]);
  const wrong = rows("FY2025 revenue was $912.0M, down from $835.3M.");
  expect(wrong.map(r=>r.status)).toEqual(["no_cell","no_cell"]);
  for (const row of wrong) expect(row.description).toBe('No cell. I check "down" only in a sentence with one move.');
  const gap = rows("FY2025 revenue was $912.0M, up from $973.9M in FY2023.");
  expect(gap.map(r=>r.status)).toEqual(["different","same"]);
  expect(gap[0].description).toContain("revenue fell from $973.9M in FY2023.");
  expect(rows("FY2025 revenue fell from $835.3M.")).toMatchObject([{status:"no_cell"}]);
});
