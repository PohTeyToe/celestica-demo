import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (path:string) => JSON.parse(readFileSync(new URL("../"+path+".json",import.meta.url),"utf8"));
const accounts = new Map<string,Company>();
function rows(ticker:string, draft:string) {
  if (!accounts.has(ticker)) accounts.set(ticker, read("public/snapshot/"+ticker).company);
  const result = checkDraft(draft,accounts.get(ticker)!).figures;
  for (const f of result) {
    expect(draft.slice(f.start,f.end)).toBe(f.raw);
    if (f.status === "no_cell") expect(f.cell).toBeUndefined();
  }
  return result;
}

// Keep both recorded verdicts, including all fault flags and signature
// tokens. The review labels, not the earlier readers, define correctness.
type Finding = [raw:string,label:string,live:string,round14:string,note:string];
type Draft = [id:string,ticker:string,kind:string,ordinary:string,name:string,text:string,findings:Finding[]];
const review: Draft[] = read("test/fixtures/review-12");
it.each(review)("review 12 %s, %s %s %s %s",(id,ticker,_kind,_ordinary,_case,text,findings)=>{
  const expected = findings.filter(([,label])=>label);
  const figures = rows(ticker,text);
  expect(figures.map(f=>f.raw),text).toEqual(expected.map(([raw])=>raw));
  for (const [i,f] of figures.entries()) {
    const [,label,live,previous] = expected[i];
    const [truth,metric,year] = label.split(":");
    if (truth === "N") expect(f.status,text).toBe("no_cell");
    if (truth === "F") expect(f.status,text).not.toBe("same");
    if (truth !== "T") continue;
    expect(f.status,text).not.toBe("different");
    if (f.cell) expect(f).toMatchObject({metric,fiscalYear:Number(year),status:"same"});
    // A figureless follow-up without a preceding stop stays attached
    // even to the last bullet. These three have "I can send ..." there.
    if (i === 1 && ["A137","A183","A229"].includes(id)) {
      expect(f.status,text).toBe("no_cell");
    } else if (id === "A376") {
      // The label "Peer comparison" does not identify an annual filing.
      expect(f.status,text).toBe("no_cell");
    } else if ([live,previous].includes("Same") || /\(FY\d+\)/.test(text)) {
      expect(f.status,text).toBe("same");
    }
  }
});

it.each([
  ["Hi Rina, Arista and Lee,", "N"], ["Hello Dr. Zhu & Jabil,", "N"],
  ["Good evening Netflix team,", "N"], ["Dear Jabil, Inc.,","N"],
  ["Greetings Ana-María, 王伟 and دينا,", "S"], ["José & Rakesh,", "S"],
  ["Hey Rina and the Celestica team,", "S"], ["Hola Dr. López,", "S"],
])("resolves recipients after a header in %s",(opening,code)=>{
  const draft = "From: Kim\r\nRe: Plans\r\nTo: Pat\r\n\r\n"+opening+
    "\r\nYour FY25 revenue was $12.39B.\r\nBest regards,\r\nKim\r\nAccount executive\r\n416-555-0100";
  expect(rows("CLS",draft)).toMatchObject([{status:code === "S" ? "same" : "no_cell"}]);
});

it.each([
  ["Revenue: $9.65B (FY24)", "S"],
  ["Revenue: $9.65B (fiscal '24).", "S"],
  ["Revenue: $9.65B (FY2025)", "D"],
  ["Net income: $832.5M (FY25, adjusted)", "N"],
  ["Revenue: $12.39B (2025)", "N"],
  ["FY24 revenue: $12.39B (FY25)", "N"],
  ["Revenue: $12.39B (FY25)\nExcluding services", "N"],
  ["FY2025 revenue was $12.39B\nAnd net income was $832.5M in FY2025", "SN"],
  ["FY2025 revenue was $12.39B\nDown 5% from FY24.", "NN"],
  ["FY2025 revenue was $12.39B\n— down 5% from FY24.", "NN"],
  ["FY2025 revenue was $12.39B\nExcluding acquisitions.\nFY2025 net income was $832.5M.", "NS"],
  ["FY24 figures we checked\n• Net income: $428M\n• Revenue: $9.65B", "SS"],
  ["Here are the FY25 figures\n• Net income: $832.5M\n• Revenue: $12.39B", "SS"],
  ["FY25 metrics for Europe\n• Net income: $832.5M\n• Revenue: $12.39B", "NN"],
  ["FY25 figures\n• Net income: $832.5M\n  Including the divestiture.\n• Revenue: $12.39B", "NS"],
  ["P.S. I saw that FY25 revenue was $12.39B.", "S"],
])("checks wrapped claims, years and sections in %s",(draft,codes)=>{
  expect(rows("CLS",draft).map(f=>f.status)).toEqual([...codes].map(s=>({S:"same",N:"no_cell",D:"different"}[s])));
});

// Unseen field set. Each symbol describes a financial figure in order.
// T is a true figure, F a false one, N a qualified or foreign one. A
// conservative refusal costs coverage but must never invert a claim.
for (const set of ["field-emails","field-lists"]) {
  const cases: [string,string,string][] = read("test/fixtures/"+set);
  it.each(cases)(set+" %s %s",(ticker,draft,labels)=>{
    const figures = rows(ticker,draft);
    expect(figures).toHaveLength(labels.length);
    for (const [i,f] of figures.entries()) {
      expect(f.raw).toMatch(/[$%]/);
      if (labels[i] === "N") expect(f.status).toBe("no_cell");
      if (f.cell) expect(f.status).toBe(labels[i] === "T" ? "same" : "different");
    }
  });
}

it.each([
  ["Hi Morgan and the Netflix team,\nYour FY25 revenue was $12.39B.", "N"],
  ["Dear the Jabil team,\nYour FY25 gross margin was 12.1%.", "N"],
  ["Hello Ms. Soto, Mr. Tang and Jo,\nYour FY25 revenue was $12.39B.", "S"],
  ["To: Mei\n\nMei\nYour FY25 revenue was $12.39B.", "S"],
  ["Aki & María\nYour FY25 revenue was $12.39B.", "S"],
  ["أحمد\nYour FY25 revenue was $12.39B.\nBest,\nSam", "S"],
  ["Hi Vera,\nRevenue was $12.39B.\nCheers,\nVera\nFY24 account team\n416-555-0100", "S"],
  ["$12.39B in FY25 revenue\n$832.5M in FY25 net income","SS"],
  ["FY25 revenue: $12.39B.\nAdjusted totals\nFY25 inventory: $2.19B\nFY25 net income: $832.5M", "SNN"],
  ["FY25 revenue: $12.39B\nExcluding the new division\nFY25 net income: $832.5M", "NS"],
  ["FY25 revenue: $12.39B\nExcluding that division\n- FY25 net income: $832.5M", "NN"],
  ["FY25 revenue: $12.39B\nOn a pro forma basis\n\nFY25 net income: $832.5M", "NS"],
  ["FY25 numbers\n- Revenue: $12.39B\n- Inventory: $2.19B\n\nFY24 numbers\n- Net income: $428.0M","SSS"],
  ["Adjusted figures\n- FY25 gross margin: 12.1%\n- FY25 inventory: $2.19B", "NN"],
  ["The annual figures we checked:\n- FY25 gross margin: 12.1%\n- FY25 inventory: $2.19B", "SS"],
  ["US results\n- FY25 revenue: $12.39B","N"],
  ["Quick notes on the call\n- FY25 sales: $12.39B\n- FY25 operating income: $1.04B","SS"],
])("keeps names, wraps and scope unambiguous in %s",(draft,codes)=>{
  expect(rows("CLS",draft).map(f=>f.status)).toEqual([...codes].map(s=>({S:"same",N:"no_cell",D:"different"}[s])));
});

it.each([
  ["Hi Vera,\nThanks!\nYour FY25 revenue was $12.39B.", "same"],
  ["Gina\nYour FY25 revenue was $12.39B.\nBest,\nSandy", "same"],
  ["Marie Lee\nYour FY25 net income was $832.5M.\nCheers,\nJulia", "same"],
  ["Non-GAAP,\nYour FY25 revenue was $12.39B.", "no_cell"],
  ["Adjusted and Organic\n- FY25 revenue: $12.39B", "no_cell"],
  ["Hi Priya,\nFY25 revenue was $12.39B, up\n28.5%.", "same"],
  ["Revenue was $12.39B in FY25,\nup 28.5%.", "same"],
])("retains a figure after a short first line in %s",(draft,status)=>{
  const result = rows("CLS",draft);
  expect(result.map(r=>r.status)).toEqual(draft.match(/[$%]/g)!.map(()=>status));
});

it.each([
  "Hey Sam,\nCan you call tomorrow?\nBest,\nRina\n416-555-0100",
  "Hello team,\nThanks!\nDo you have time tomorrow?\nKind regards,\nSam Lee | 555-555-0123",
  "Can we catch up on Thursday?\nRegards,\nMo\nAccount manager\n(416) 555-0198",
])("ignores signature contact numbers even without a financial claim — %s",draft=>{
  expect(rows("CLS",draft)).toEqual([]);
});
