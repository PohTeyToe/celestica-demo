import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

function snapshot(ticker: string): Company {
  return JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8")).company;
}
const mercury = snapshot("MRCY");
const rows = (text:string) => checkDraft(text,mercury).figures;
const claim = "FY2025 revenue was $912.0M.";
const address = " · Mercury Systems · FY2025 Revenue (year ended June 27, 2025, USD, annual, as filed)";
const limit = 'No cell. "up to" gives a limit.';
function noCell(text: string, count = 1, reason?: string) {
  const figures = rows(text);
  expect(figures.map(f=>f.status),text).toEqual(Array(count).fill("no_cell"));
  for (const f of figures) {
    expect(f.cell).toBeUndefined();
    if (reason) expect(f.description).toBe(reason);
    else expect(f.description).toMatch(/^No cell\. .*".+"\.$/);
  }
}

const otherCompanies = [
  "Netflix","Apple","Boeing","Netflix Inc.","General Motors","Celestica","AAPL",
  "Walmart","Cisco","ResMed","Amazon","FormFactor","Arista Networks","Enphase Energy",
];
// Mercury Marine is absent from the public-filer directory.
const otherRecipients = [
  "Mercury Marine",
  "Dana","Sam","Lee","Maya","John Smith","Anne-Marie","O’Neil","José","Zoe","Ali",
  "Jo","Samir","Priya","Mei","Lisa Chen",
];
for (const [names,status] of [[otherCompanies,"no_cell"],[otherRecipients,"same"]] as const) {
  it.each(names.flatMap(name => [
    `Hello ${name}, your ${claim}`,
    `Hello ${name}, ${claim}`,
    `Dear ${name}, you reported FY2025 revenue of $912.0M.`,
    `Hi ${name}, I saw Mercury's FY2025 revenue came in at $912.0M.`,
  ]))("checks the recipient of an inline greeting: %s", text=>{
    if (status === "no_cell" && /, you[r]? /i.test(text)) noCell(text);
    else expect(rows(text)).toMatchObject([{status:"same",fiscalYear:2025}]);
  });

  it.each(names)("checks the same name on a greeting line: %s", name=>{
    for (const line of ["\n","\r\n","\n\n"]) {
      const draft = `Hi ${name},${line}Your ${claim}`;
      if (status === "no_cell") noCell(draft);
      else expect(rows(draft)).toMatchObject([{status,fiscalYear:2025}]);
    }
  });
}
it.each(["Hello Mercury Systems,","Dear MRCY,","Hi Mercury,","Hi MERCURY SYSTEMS INC,"])("accepts %s", greeting=>{
  expect(rows(greeting+" your "+claim)[0].description).toBe("Same as filing ($912.0M)"+address+'\naside "'+greeting.slice(0,-1)+'"');
  expect(rows(greeting+" "+claim)[0].status).toBe("same");
});
it.each(["I saw that","I noticed that"])("accepts a complete reporting frame: %s", frame=>{
  expect(rows(frame+" your "+claim)[0].description).toBe("Same as filing ($912.0M)"+address+'\naside "'+frame+'"');
  noCell(frame+" Netflix's "+claim);
  noCell(frame+" your FY2025 revenue was $912.0M and Netflix lost $37.9M.",2);
});
it("reads an inline personal greeting and rejects a different company",()=>{
  expect(rows("Hi Sam, I saw Mercury's FY2025 revenue came in at $989M, up 18% on the year. Congrats on the quarter.").map(r=>r.status)).toEqual(["different","different"]);
  expect(rows("Hello Netflix, your "+claim)[0].description).toBe('No cell. I don\'t read "Netflix".');
});

const markers = ["about","approximately","approx.","roughly","around","~"];
it.each(markers)("compares %s at the printed precision in lists and prose", marker=>{
  for (const lead of ["FY2025 revenue: ","FY2025 revenue was ","Your FY2025 sales came in at "]) {
    const prefix = lead+marker+(marker==="~" ? "" : " ");
    expect(rows(prefix+"$912.0M.")).toMatchObject([{
      status:"same",raw:"$912.0M",description:"About $912.0M. Same as filing at this precision ($912.0M)"+address,
    }]);
    expect(rows(prefix+"$913.0M.")).toMatchObject([{
      status:"different",description:"About $913.0M. Different at this precision, filing says $912.0M"+address,
    }]);
  }
  const result = rows(`FY2025 revenue was ${marker} $912.0M, up ${marker} 9.2% from FY2024.`);
  expect(result.map(f=>f.status)).toEqual(["same","same"]);
  expect(result[1].description).toContain("About 9.2%. Same as filing at this precision (9.2%)");
  expect(rows(`FY2025 revenue grew ${marker} 9.2% to ${marker} $912.0M.`).map(r=>r.status)).toEqual(["same","same"]);
  expect(rows(`You lost ${marker} $37.9M in FY2025.`)[0].description).toContain("Same as filing at this precision (a loss of $37.9M)");
});

const bounds = [
  "almost","nearly","up to","at least","at most","over","under","more than","less than",
  "a maximum of","north of","just shy of","a minimum of","capped at","as much as","as little as",
  "close to","in excess of","south of","somewhere near","in the neighborhood of","above","below",
];
it.each(bounds.flatMap(bound=>markers.flatMap(marker=>[marker+" "+bound,bound+" "+marker])))(
  "cannot turn a bound into a comparison: %s", words=>{
    const reason = words.includes("up to") ? limit : undefined;
    noCell("FY2025 revenue was "+words+" $912.0M.",1,reason);
    noCell("FY2025 revenue: "+words+" $912.0M.",1,reason);
  },
);

it.each(markers.flatMap(marker=>[
  `${marker} FY2025 revenue was $912.0M.`,
  `FY2025 ${marker} revenue was $912.0M.`,
  `FY2025 revenue ${marker} was $912.0M.`,
  `FY2025 revenue was USD ${marker} 912 million.`,
  `FY2025 revenue was $912 ${marker} million.`,
  `FY2025 revenue was $912.0M ${marker} in USD.`,
  `FY2025 revenue was ${marker} ${marker} $912.0M.`,
  `FY2025 revenue was ${marker} EUR $912.0M.`,
  `FY2025 revenue was ${marker} $912.0M per share.`,
]))("allows a single marker only next to the number: %s",text=>noCell(text));

const joins = ["compared with","compared to","versus","vs."];
it.each(joins)("uses both stated years with %s", join=>{
  const result = rows(`FY2025 revenue was $912.0M, ${join} $835.3M in FY2024.`);
  expect(result).toMatchObject([
    {status:"same",cell:{fiscalYear:2025,label:"Revenue",value:912020000}},
    {status:"same",cell:{fiscalYear:2024,label:"Revenue",value:835275000}},
  ]);
  expect(result[1].description).toContain("Mercury Systems · FY2024 Revenue");
  expect(rows(`Revenue was $912.0M in FY2025 ${join} approx. $835.3M in FY2023.`)).toMatchObject([
    {status:"same",fiscalYear:2025},{status:"different",fiscalYear:2023,cell:{display:"$973.9M"}},
  ]);
  expect(rows(`FY2025 revenue was $912.0M ${join} $835.3M in FY2010.`)).toMatchObject([
    {status:"same",fiscalYear:2025},{status:"no_cell"},
  ]);
});
it.each(joins)("accepts a short comparison year after %s",join=>{
  expect(rows(`FY2025 revenue was $912.0M, ${join} $835.3M in FY24.`)).toMatchObject([
    {status:"same",fiscalYear:2025},{status:"same",fiscalYear:2024},
  ]);
});
it.each(joins.flatMap(join=>[
  `FY2025 revenue was $912.0M, ${join} $835.3M in FY2025.`,
  `FY2025 revenue was $912.0M, ${join} $835.3M in CY2024.`,
  `FY2025 revenue was $912.0M, ${join} $835.3M last year.`,
  `FY2025 revenue was $912.0M, ${join} at most $835.3M in FY2024.`,
]))("requires two distinct fiscal years for a comparison: %s",text=>noCell(text,2));

it.each(joins.flatMap(join=>[
  [`FY2025 revenue was $912.0M, ${join} $835.3M.`,[2025,null]],
  [`Revenue was $912.0M, ${join} $835.3M.`,[null,null]],
  [`Revenue was $912.0M, ${join} $835.3M in FY2024.`,[null,2024]],
] as const))("requires a local date for each side of a comparison: %s",(text,years)=>{
  const result = rows(text);
  expect(result.map(r=>r.fiscalYear ?? null)).toEqual(years);
  expect(result.map(r=>r.status)).toEqual(years.map(y=>y ? "same" : "no_cell"));
});

it("accepts the amount on either side of a complete metric phrase",()=>{
  expect(rows("$912.0M in FY2025 revenue with 27.9% gross margin")).toMatchObject([
    {status:"same",cell:{label:"Revenue",fiscalYear:2025}},
    {status:"same",cell:{label:"Gross margin",fiscalYear:2025}},
  ]);
  expect(rows("FY2025 revenue of $912.0M")[0].description).toBe("Same as filing ($912.0M)"+address);
  expect(rows("a 27.9% gross margin in FY2025")).toMatchObject([{status:"same",fiscalYear:2025,cell:{label:"Gross margin"}}]);
  noCell("$912.0M in FY2025 revenue with 27.9% adjusted gross margin",2);
  noCell("a 27.9% gross margin per share in FY2025");
  noCell("a $254.5M gross margin in FY2025");
});

it("uses the latest filing only in an undated draft without a comparison",()=>{
  const undated = {status:"no_cell",description:"No cell. No fiscal year in this sentence."};
  expect(rows("Revenue was $912.0M and inventory was $367.0M. FY2025.")).toMatchObject([undated,undated]);
  const result = rows("Revenue was $912.0M and inventory was $367.0M.");
  expect(result).toMatchObject([{status:"different",fiscalYear:2026},{status:"same",fiscalYear:2026}]);
  expect(result[0].description).toMatch(/^No year in the draft\. Compared with the latest filed year, FY2026\. /);
  const cls = checkDraft("Revenue was $12.39B.",snapshot("CLS"));
  expect(cls.figures[0].description).toContain("No year in the draft. Compared with the latest filed year, FY2025. Same as filing ($12.39B)");
  expect(rows("Revenue was about $983.6M.")[0].description).toContain("FY2026. About $983.6M. Same as filing at this precision");
  expect(rows("Revenue was $912.0M for the year ended June 27, 2025.")[0].description).toBe("Same as filing ($912.0M)"+address);
});
it.each(["last year","this quarter","Q3","year to date","trailing","next year","the trailing twelve months","YTD","last fiscal year","this year","the prior quarter","Q4","next quarter","year-to-date","the first half","the last 12 months"].flatMap(period=>[
  `${period} revenue was $983.6M.`,
  `Revenue ${period} was $983.6M.`,
  `Revenue was $983.6M ${period}.`,
]))("never assigns a default year to a partial or relative period: %s",text=>noCell(text));
