import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const companies = new Map<string,Company>();
function check(ticker: string, draft: string, expected: string) {
  if (!companies.has(ticker)) {
    const file = new URL(`../public/snapshot/${ticker}.json`,import.meta.url);
    companies.set(ticker,JSON.parse(readFileSync(file,"utf8")).company);
  }
  const {figures} = checkDraft(draft,companies.get(ticker)!);
  const statuses: Record<string,string> = {S:"same",D:"different",N:"no_cell"};
  expect(figures.map(f=>f.status),draft).toEqual([...expected].map(code=>statuses[code]));
  for (const f of figures) {
    expect(draft.slice(f.start,f.end)).toBe(f.raw);
    if (f.status === "no_cell") expect(f.cell).toBeUndefined();
    else expect(f.cell?.company).toBe(companies.get(ticker)!.name);
  }
  return figures;
}

// The findings include both lowercase and capitalized words after the period.
it.each([
  ["MRCY","Non-U.S. revenue was $912.0M in FY2025."],
  ["ANET","Non-U.S. revenue was $9.01B in FY2025."],
  ["MRCY","U.S. revenue was $912.0M in FY2025."],
  ["MRCY","Mercury's U.S. revenue was $912.0M in FY2025."],
  ["MRCY","U.S. revenue rose to $912.0M in FY2025."],
  ["MRCY","In the U.S. revenue fell to $912.0M in FY2025."],
  ["ENPH","U.S. revenue fell to $1.47B in FY2025."],
  ["MRCY","Adj. operating income was -$19.6M in FY2025."],
  ["MRCY","Adj. net income was -$37.9M in FY2025."],
  ["RMD","Adj. net income was $1.52B in FY2026."],
  ["MRCY","Est. revenue was $983.6M."],
  ["MRCY","E.g. revenue was $983.6M."],
  ["MRCY","International revenue was $912.0M in FY2025."],
  ["MRCY","Adjusted net income was -$37.9M in FY2025."],
  ["MRCY","Hi Netflix,\nYour FY2025 revenue was $912.0M."],
  ["MRCY","Hello Netflix, your FY2025 revenue was $912.0M."],
  ["MRCY","Revenue fell to:\n$912.0M in FY2025 revenue."],
  ["MRCY","## Revenue fell\n$912.0M in FY2025 revenue."],
  ["MRCY","Hi team sales fell\nYour FY2025 revenue was $912.0M."],
  ["MRCY","Excluding acquisitions,\nFY2025 revenue was $912.0M."],
  ["MRCY","Defense segment:\nFY2025 revenue was $912.0M."],
  ["MRCY","Down:\nFY2025 revenue was $912.0M."],
  ["MRCY","Revenue fell sharply:\nFY2025 revenue was $912.0M."],
])("%s keeps the qualifier or recipient with the claim — %s",(ticker,text)=>{ check(ticker,text,"N"); });

it.each([
  ["MRCY","FY2025 revenue was up 9.2%.","S","Same as filing (9.2%)"],
  ["MRCY","Revenue was up 7.9% in FY2026 to $983.6M.","SS","Same as filing (7.9%)"],
  ["MRCY","FY2026 gross margin rose 0.7 points.","N","No cell. I don't check changes in points."],
  ["MRCY","Revenue rose from $912.0M in FY2025 to $835.3M in FY2024.","NN","No cell. FY2025 comes after FY2024, so it can't be the starting year."],
  ["MRCY","FY2025 revenue was $912.0M, up 9.2% from FY2023.","NN","No cell. FY2025 growth uses FY2024. You gave FY2023."],
  ["MRCY","FY2025 revenue was up to $912.0M.","N",'No cell. "up to" gives a limit.'],
  ["MRCY","FY2026 revenue was $983.6M, down from $912.0M in FY2010.","NN",'No cell. No filing data for "FY2010 Revenue".'],
  ["MRCY","FY2025 revenue fell to about $912M.","D","About $912M. Wrong direction. $912M matches the filing at this precision, but revenue rose from $835.3M in FY2024."],
  ["MRCY","FY2024 revenue was $835.3M, a change of 14.2%.","SN",'No cell. Give "a change of" a + or − sign.'],
  ["LAZR","FY2025 revenue was $66.0M, a change of 12.4%.","SN",'No cell. Give "a change of" a + or − sign.'],
  ["CLS","FY2025 revenue was $12.39B, a change of 28.5%.","SN",'No cell. Give "a change of" a + or − sign.'],
  ["MRCY","FY2024 revenue was $835.3M, a change of -14.2%.","SS","Same as filing (-14.2%)"],
  ["CLS","FY2025 revenue was $12.39B, a change of +28.5%.","SS","Same as filing (28.5%)"],
  ["ENPH","FY2025 revenue fell to about $1.47B.","D","About $1.47B. Wrong direction. $1.47B matches the filing at this precision, but revenue rose from $1.33B in FY2024."],
  ["CLS","FY2025 revenue was about $12.39B, down from $9.65B in FY2024.","DS","About $12.39B. Wrong direction. $12.39B matches the filing at this precision, but revenue rose from $9.65B in FY2024."],
])("%s explains the result — %s",(ticker,draft,expected,description)=>{
  const rows = check(ticker,draft,expected);
  expect(rows.map(f=>f.description.split(" · ")[0])).toContain(description);
  if (expected === "NN") expect(rows[1].description).toBe(description);
});

it.each([
  ["ANET","FY2025 gross margin rose to 64.1%.","64.13% in FY2024 to 64.06% in FY2025."],
  ["ANET","FY2025 gross margin was 64.1%, up from 64.1% in FY2024.","64.13% in FY2024 to 64.06% in FY2025."],
  ["FORM","FY2025 operating margin was 7.3%, up from 7.3% in FY2022.","7.34% in FY2022 to 7.27% in FY2025."],
  ["MRCY","FY2025 operating margin was -2.2%, down from -2.2% in FY2023.","-2.23% in FY2023 to -2.15% in FY2025."],
])("%s shows both values when the usual precision hides a move — %s",(ticker,text,detail)=>{
  const [row] = check(ticker,text,text.includes("from") ? "DS" : "D");
  expect(row.description).toContain(detail);
});

const cases = [
  ["MRCY","Mercury","$912.0M","$835.3M","9.2%","up","rose","Net loss was $37.9M."],
  ["CLS","Celestica","$12.39B","$9.65B","28.5%","up","grew","Net income was $832.5M."],
  ["LAZR","Luminar","$66.0M","$75.4M","12.4%","down","fell","Net loss was $366.3M."],
] as const;
for (const [ticker,company,amount,prior,rate,word,verb,next] of cases) {
  const claim = `FY2025 revenue was ${amount}.`;
  it.each(["FY2025","FY 2025","FY25","FY'25","FY’25","Fiscal 2025","Fiscal '25","Fiscal ’25","Fiscal year 2025","the 2025 fiscal year","In the 2025 fiscal year"])(
    ticker+" reads %s once and never carries it into the next sentence",year=>{
      const [first,other] = check(ticker,`${year} revenue was ${amount}. ${next}`,"SN");
      expect(first).toMatchObject({raw:amount,fiscalYear:2025});
      expect(other.description).toBe("No cell. No fiscal year in this sentence.");
      check(ticker,`Revenue was ${amount} in ${year.replace(/^In /,"")}.`,"S");
    });
  it(ticker+" keeps a bare year out of the filing address and the figure count",()=>{
    const [first,other] = check(ticker,`Revenue was ${amount} in 2025. ${next}`,"NN");
    expect(first.description).toBe('No cell. Write "FY2025" for a fiscal year.');
    expect(other.description).toBe("No cell. No fiscal year in this sentence.");
    check(ticker,`${next} In 2025.`,"N");
    check(ticker,`Revenue was $2025. ${next}`,"D"+(ticker==="MRCY" ? "D" : "S"));
  });
  it.each(["X.","U.S.","U.K.","E.U.","N.A.","Adj.","Est.","Incl.","Excl.","Ex.","Approx.","Vs.","No.","Inc.","Corp.","Ltd.","Co.","E.g.","I.e.","FY.","Q."])(
    ticker+" does not split at %s",prefix=>{
      check(ticker,`${prefix} Revenue was ${amount} in FY2025.`,"N");
      check(ticker,`${prefix} ${claim}`,"N");
    });
  it.each(["non-","adj","adjusted","organic","core","U.S.","international","segment","recurring","pro forma","constant-currency","cloud-only","non-GAAP"])(
    ticker+" requires the exact measure after %s",modifier=>{
      check(ticker,`FY25 ${modifier} revenue was ${amount}.`,"N");
      check(ticker,`${modifier}-revenue was ${amount} in FY25.`,"N");
      check(ticker,`FY25 ${modifier} revenue ${verb} ${rate}.`,"N");
    });
  it.each(["Hi Netflix,","Hello Xylophone","Dear XYZ,","Hi Sam Other,","Hello Dana deferred revenue,","Dear Hidden Sales,"])(
    ticker+" keeps %s unresolved across the draft",greeting=>{
      for (const gap of ["\n","\r\n\r\n","\nThanks for your time. "]) {
        check(ticker,greeting+gap+"Your "+claim+" Our "+claim,"NN");
      }
    });
  it.each(["Hi Dana,","Dear Rose","Hello "+company+",","Hi "+ticker])(
    ticker+" resolves %s without hiding a move",greeting=>{ check(ticker,greeting+"\nYour "+claim,"S"); });
  it.each(["## Revenue fell","- Revenue fell","* Revenue fell","Revenue fell to:","Revenue fell to","Revenue fell from","Excluding acquisitions,","Defense segment:","Hi team sales fell","Revenue fell","Organic"])(
    ticker+" keeps %s on the next line",line=>{
      for (const gap of ["\n","\r\n","\n\n","\u2028"]) check(ticker,line+gap+claim,"N");
    });
  it(ticker+" checks only whole growth phrases",()=>{
    const opposite = word==="up" ? "down" : "up";
    check(ticker,`FY25 revenue was ${word} ${rate}.`,"S");
    check(ticker,`FY25 revenue was ${opposite} ${rate}.`,"D");
    check(ticker,`FY25 revenue ${verb} ${rate} over FY'24.`,"S");
    check(ticker,`FY25 revenue growth was ${word==="down"?"-":""}${rate} vs. fiscal '24.`,"S");
    check(ticker,`Revenue ${verb} from ${prior} in FY24 to ${amount} in the 2025 fiscal year.`,"SS");
    check(ticker,`FY25 revenue was roughly ${word} ${rate}.`,"N");
    check(ticker,`FY25 revenue was ${word} ${rate} and inventory was $1M.`,"NN");
    check(ticker,`FY25 revenue was ${word} ${rate} from fiscal 2023.`,"N");
    check(ticker,`FY25 revenue was ${word} ${rate} from FY26.`,"N");
    check(ticker,`FY25 revenue was up to ${amount}.`,"N");
    check(ticker,`FY25 gross margin rose 0.7 points.`,"N");
    check(ticker,`FY25 revenue was ${amount}, ${word} from ${prior} in FY2010.`,"NN");
  });
}

it("only breaks at sentence punctuation followed by a new sentence",()=>{
  check("MRCY","We spoke. Revenue was $912.0M in FY2025.","S");
  check("MRCY","We spoke. $912.0M in FY2025 revenue.","S");
  check("MRCY","We spoke. 27.9% gross margin in FY2025.","S");
  check("MRCY","Unlisted. revenue was $912.0M in FY2025.","N");
  check("MRCY","FY2025 operating income was $(19.6)M. Net loss was $37.9M in FY25.","SS");
  check("MRCY","FY2025 revenue fell to $912.0M\nFY2025 gross margin was 27.9%.","NN");
  check("MRCY","FY2025 revenue was $912.0M\nFY2025 gross margin fell to 27.9%.","NN");
});

// Literal answers for the 30 drafts committed before the parser changed.
const sellers: [string,string][] = JSON.parse(readFileSync(new URL("./fixtures/seller-sentences.json",import.meta.url),"utf8"));
const expected = [
  "S","N","SS","S","N", "SS","N","S","S","N", "SS","SS","N","N","S",
  "S","N","SS","S","S", "N","S","SS","S","NN", "S","N","SS","S","N",
];
it.each(sellers.map(([ticker,text],i)=>[ticker,text,expected[i]]))("%s seller sentence — %s",(ticker,text,statuses)=>{ check(ticker,text,statuses); });

// The review's separate seller set. An unfamiliar verb or a relative
// year still has no cell even when the figure happens to be correct.
it.each([
  ["MRCY","Mercury's FY2026 revenue was $983.6M.","S"],
  ["MRCY","Revenue was up 7.9% in FY2026 to $983.6M.","SS"],
  ["MRCY","Mercury posted a net loss of $29.7M in FY2026.","S"],
  ["MRCY","Gross margin improved to 28.6% in FY2026.","N"],
  ["RMD","ResMed grew revenue 9.9% to $5.65B in FY2026.","NN"],
  ["RMD","ResMed's net income was $1.52B in fiscal 2026.","S"],
  ["RMD","ResMed's operating margin was 33.4% last year.","N"],
  ["ENPH","Enphase revenue rebounded to $1.47B in FY2025.","N"],
  ["ENPH","Enphase's FY2025 net income was $172.1M, up from $102.7M the year before.","NN"],
  ["FORM","FormFactor's revenue was $785.0M in FY2025, up 2.8%.","SS"],
  ["FORM","FormFactor spent $115.7M on R&D in FY2025.","N"],
  ["ANET","Arista's FY2025 revenue grew 28.6% year over year to $9.01B.","SS"],
  ["ANET","Arista's gross margin was 64.1% in FY2025.","S"],
  ["CLS","Celestica's FY2025 revenue was $12.39B, up from $9.65B in FY2024.","SS"],
  ["CLS","Celestica's net income nearly doubled to $832.5M in FY2025.","N"],
  ["CLS","In FY2025, Celestica's capex was $201.2M.","S"],
  ["LAZR","Luminar's FY2025 revenue fell to $66.0M.","S"],
  ["LAZR","Luminar's net loss was $366.3M in FY2025.","S"],
  ["MRCY","Mercury's R&D spending was $59.7M in FY2026.","N"],
  ["MRCY","Inventory at Mercury was $367.0M at the end of FY2026.","N"],
])("%s review seller sentence — %s",(ticker,text,statuses)=>{ check(ticker,text,statuses); });
