import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import currencies from "../data/currencies.json" with {type:"json"};
import issuers from "../data/sec-issuers.json" with {type:"json"};
import { checkDraft } from "../src/draft-check.ts";
import { otherIssuer } from "../src/draft-mail.ts";
import { filingScopes } from "../src/filing-scopes.ts";
import type { Company } from "../src/model.ts";

const account = (ticker:string):Company => JSON.parse(readFileSync(new URL("../public/snapshot/"+ticker+".json",import.meta.url),"utf8")).company;
const cls = account("CLS");
const under = (heading:string) => checkDraft(heading+"\n- FY2025 revenue: $12.39B",cls).figures;

it.each([
  "Aerospace", "Lifecycle Solutions figures", "Toronto site revenue", "Management case", "Bull case", "Scenario", "Ballpark",
  "Rumoured", "Unconfirmed", "Since the spin-off", "In euros", "Per employee", "Competitor snapshot", "Two years ago",
  "Base case", "Best case", "Worst-case", "What-if", "Draft figures", "Tentative", "Approximate", "Three quarters back",
  "Two fiscal years", "Per share", "Per site", "Per kiosk", "Per unit", "Per vehicle", "Per technician", "In cad",
  "Local currency", "For Sam and Jabil", "Flex's numbers", "Peer group", "End market", "Assembly lines", "Lifecycle services",
])("blocks a different reading under %s",heading=>{
  expect(under(heading)).toMatchObject([{raw:"$12.39B",status:"no_cell"}]);
});

it.each([
  "Background", "Draft", "Toronto site", "Lifecycle Solutions", "Prep for Thursday", "Here's what I have:", "Pulled these from the 10-K:",
  "Celestica", "CELESTICA INC", "Per the annual report", "US dollars", "U.S. dollars", "Figures in USD",
])("names the complete filing cell under %s",heading=>{
  expect(under(heading)).toMatchObject([{
    raw:"$12.39B",status:"same",
    description:"Same as filing ($12.39B) · Celestica · FY2025 Revenue (year ended December 31, 2025, USD, annual, as filed)\nunder \""+heading.replace(/:$/,"")+"\"",
  }]);
});

it.each(Object.entries(currencies))("allows only the filing currency for %s and its names",(code,names)=>{
  for (const label of [code,...names]) {
    expect(under("Shown in "+label+":"),label).toMatchObject([{status:code === "USD" ? "same" : "no_cell"}]);
  }
});

it("distinguishes the selected issuer from every other full SEC title",()=>{
  const accepted = new Set(issuers.map(([,title])=>title).filter(name=>!otherIssuer(name,cls)));
  expect([...accepted]).toEqual(["CELESTICA INC"]);
});

it("uses business dimensions and named divisions, excluding unrelated dimensions",()=>{
  const html = '<xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">a:DataCenterSegmentMember</xbrldi:explicitMember>'+
    '<xbrldi:explicitMember dimension="a:DebtAxis">a:OtherBorrowingsMember</xbrldi:explicitMember>';
  expect(filingScopes(html,"The group consists of Robotics and Power Tools businesses.")).toEqual(["Data Center","Power Tools","Robotics"]);
});

it.each([
  ["CLS","Capital Equipment","FY2025 revenue: $12.39B"], ["MRCY","Airborne","FY2026 revenue: $983.6M"],
  ["RMD","Sleep and Breathing Health","FY2026 revenue: $5.65B"], ["ENPH","Microinverter","FY2025 revenue: $1.47B"],
  ["FORM","Probe Cards","FY2025 revenue: $785.0M"],
])("keeps %s filing names scoped to their issuer",(ticker,name,claim)=>{
  const company = account(ticker);
  expect(checkDraft(claim,company).figures).toMatchObject([{status:"same"}]);
  expect(checkDraft(name+":\n- "+claim,company).figures).toMatchObject([{status:"no_cell"}]);
  expect(checkDraft(name+":\n- FY2025 revenue: $9.01B",account("ANET")).figures).toMatchObject([{status:"same"}]);
});
