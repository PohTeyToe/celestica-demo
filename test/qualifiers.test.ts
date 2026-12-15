import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const account = (ticker:string):Company => JSON.parse(readFileSync(new URL("../public/snapshot/"+ticker+".json",import.meta.url),"utf8")).company;
const cls = account("CLS");
const under = (heading:string) => checkDraft(heading+"\n- FY2025 revenue: $12.39B",cls);

it.each([
  "Aerospace", "Lifecycle Solutions figures", "Toronto site revenue", "Management case", "Bull case", "Scenario", "Ballpark",
  "Rumoured", "Unconfirmed", "Since the spin-off", "In euros", "Per employee", "Competitor snapshot", "Two years ago",
  "Base case", "Best case", "Worst-case", "What-if", "Draft figures", "Tentative", "Approximate", "Three quarters back",
  "Two fiscal years", "Per share", "Per site", "Per kiosk", "Per unit", "Per vehicle", "Per technician", "In cad",
  "Local currency", "For Sam and Jabil", "Flex's numbers", "Peer group", "End market", "Assembly lines", "Lifecycle services",
])("quotes the surrounding text under %s",heading=>{
  expect(under(heading)).toMatchObject({figures:[{raw:"$12.39B",status:"same"}],unread:[{text:heading}]});
});

it.each([
  "Background", "Draft", "Toronto site", "Lifecycle Solutions", "Prep for Thursday", "Here's what I have:", "Pulled these from the 10-K:",
  "Celestica", "CELESTICA INC", "Per the annual report", "US dollars", "U.S. dollars", "Figures in USD",
])("names the complete filing cell under %s",heading=>{
  const {figures:[row],unread} = under(heading);
  expect(row.status).toBe("same");
  expect(row.cell).toMatchObject({company:"Celestica",label:"Revenue",fiscalYear:2025});
  expect(unread.map(n=>n.text)).toEqual([heading]);
});

it.each([
  ["CLS","Capital Equipment","FY2025 revenue: $12.39B"], ["MRCY","Airborne","FY2026 revenue: $983.6M"],
  ["RMD","Sleep and Breathing Health","FY2026 revenue: $5.65B"], ["ENPH","Microinverter","FY2025 revenue: $1.47B"],
  ["FORM","Probe Cards","FY2025 revenue: $785.0M"],
])("quotes %s labels for either issuer",(ticker,name,claim)=>{
  const company = account(ticker);
  expect(checkDraft(claim,company).figures).toMatchObject([{status:"same"}]);
  expect(checkDraft(name+":\n- "+claim,company)).toMatchObject({figures:[{status:"same"}],unread:[{text:name+":"}]});
  expect(checkDraft(name+":\n- FY2025 revenue: $9.01B",account("ANET"))).toMatchObject({figures:[{status:"same"}],unread:[{text:name+":"}]});
});
