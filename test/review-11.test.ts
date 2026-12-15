import { historical } from "./expect-reading.ts";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (file:string) => JSON.parse(readFileSync(new URL("../"+file+".json",import.meta.url),"utf8"));
const companies = new Map<string,Company>();
function check(ticker:string, text:string, expected:string) {
  if (!companies.has(ticker)) companies.set(ticker,read("public/snapshot/"+ticker).company);
  const {figures} = checkDraft(text,companies.get(ticker)!);
  historical(figures,expected,text);
  for (const row of figures) {
    expect(text.slice(row.start,row.end)).toBe(row.raw);
    if (row.status === "no_cell") expect(row.cell).toBeUndefined();
    else expect(row.cell?.company).toBe(companies.get(ticker)!.name);
  }
  return figures;
}

// The fixture preserves every original Expect entry. Apply the reviewer's
// own corrections and the explicit annual-cell and paragraph rules here.
const decisions = new Map<number,string>([
  [88,"S"],   // A subject without a pointer is outside the body.
  [411,"S"],  // Separate prose paragraph without a pointer.
  [247,"S"],  // The day 31 belongs to the date, leaving just the amount.
  [264,"N"],  // Previously S. A person after “per” is not a filing, audience or meeting.
  [281,"SW"], // Only the later level carries a direction.
  [290,"SN"], // The second bullet cannot qualify the first.
  [293,"N"],  // A growth base alone does not state the target year.
  [407,"W"], // A fiscal heading applies across one blank before the first item.
  [316,"N"],  // "Narrowed" remains outside the direction grammar.
]);
const review: [number,string,string,string][] = read("test/fixtures/review-11");
it.each(review)("review 11 #%i %s — %s",(id,ticker,text,expected)=>{
  check(ticker,text,decisions.get(id) ?? expected);
});

const probes: [string,string,string,string?][] = read("test/fixtures/headings");
it.each(probes)("%s checks headings, item boundaries and dates — %s",(ticker,text,expected,label)=>{
  const rows = check(ticker,text,expected);
  if (label) for (const [i,row] of rows.entries()) {
    if (expected[i] === "N" && row.cell) expect(row.description).toContain(label);
  }
});

for (const [set,expected] of [
  ["seller-emails",["S","S","S","S","WW","SS","S","N","SS","SS","S","S","SS","N","SS","S","SS","S","S","S"]],
  ["seller-lists",["SSS","SSS","SSS","WSS","SSS","SS","SSS","SSS","SSS","NNS","SSS","SSSS"]],
] as const) {
  const inputs: [string,string][] = read("test/fixtures/"+set);
  it.each(inputs.map(([ticker,text],i)=>[ticker,text,expected[i]]))(set+" %s — %s",(ticker,text,codes)=>{
    check(ticker,text,codes);
  });
}

// The two versions are the untouched memory and tool briefs, in source
// order. These are the editor results, separate from December's scorer.
it.each([
  ["ENPH","SSSSSS","NNSSNNNNNSSSSSSNN"],
  ["MRCY","WWWNNSWWS","SSSSSSSSSSSSSSN"],
  ["FORM","SSSSNNNNNNWWWW","SSSSSSSSSSSSSS"],
  ["RMD","SSSWWWWWSWSSSS","SSSSSSSSSSSSSSN"],
  ["CLS","SNNNNNNN","SSSSSSSSSSSSSNNNN"],
  ["LAZR","SSSNNNNNN","SSSWSSSSSSSSSSSSNNS"],
  ["ANET","SSSWSWWSSWWSWNNN","SSNNNNSSSSSSNNNNNSN"],
])("preserves both saved %s editor readings",(ticker,memory,tools)=>{
  for (const [i,expected] of [memory,tools].entries()) {
    const text = readFileSync(new URL(`../runs/${ticker}/v${i+1}.md`,import.meta.url),"utf8");
    check(ticker,text,expected);
  }
});

// The review's lookup used a filer outside the example accounts.
// FY2025 revenue from Jabil's 10-K, accession 0001628280-25-045293.
it("reads the explicit company after the Jabil ticker lookup",()=>{
  const company: Company = {
    ticker:"JBL",name:"Jabil",legalName:"JABIL INC",cik:898293,
    market:"Electronics manufacturer",fiscalYearEnd:"0831",
    sources:{companyfacts:"https://data.sec.gov/api/xbrl/companyfacts/CIK0000898293.json",
      submissions:"https://data.sec.gov/submissions/CIK0000898293.json"},
    filings:[],excerpts:[],facts:[{
      metric:"revenue",tag:"us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
      fiscalYear:2025,periodEnd:"2025-08-31",value:29_802_000_000,unit:"USD",accession:"0001628280-25-045293",
    }],
  };
  const {figures} = checkDraft("Jabil's FY2025 revenue was $29.80B.",company);
  expect(figures).toMatchObject([{status:"same",fiscalYear:2025,cell:{company:"Jabil",value:29_802_000_000}}]);
});
