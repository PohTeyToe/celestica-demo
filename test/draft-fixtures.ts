import { readdirSync, readFileSync } from "node:fs";
import type { Company } from "../src/model.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const accounts = new Map<string, Company>();
export function account(ticker: string) {
  if (!accounts.has(ticker)) accounts.set(ticker, read("../public/snapshot/"+ticker+".json").company);
  return accounts.get(ticker)!;
}

// Keep repeated drafts and both members of a pair. These are all the input
// formats in fixtures. The ticker snapshots contain SEC facts, not drafts.
function inputs(set: string, row: string[]): [string, string][] {
  switch (set) {
    case "claims-19": return [[row[0], row[4]]];
    case "context-17": return [["CLS", row[1] === "heading" ?
      row[2]+"\n- FY2025 revenue: $12.39B" : "FY2025 revenue was $12.39B. "+row[2]]];
    case "context-18": return [[row[0], row[2]]];
    case "context-20": return [["CLS", row[1]]];
    case "pairs-19": return [["CLS", row[1]], ["CLS", row[2]]];
    case "perturbations-21": case "review-11": case "review-18": case "review-19": case "review-20": return [[row[1], row[2]]];
    case "traps-21": return [[row[2], row[3]]];
    case "review-12": return [[row[1], row[5]]];
    case "review-13": case "review-14": case "review-15": case "review-16": return [[row[1], row[3]]];
    default: return [[row[0], row[1]]];
  }
}

export function* drafts() {
  for (const file of readdirSync(new URL("fixtures/", import.meta.url)).sort()) {
    if (!file.endsWith(".json") || file === "ANET.json" || file === "CLS.json") continue;
    const set = file.slice(0,-5);
    const data = read("fixtures/"+file);
    for (const [i,row] of (data.drafts ?? data).entries()) {
      for (const [j,[ticker,text]] of inputs(set,row).entries()) {
        yield {set, id: set+"/"+(i+1)+(j ? "b" : ""), text, company:account(ticker)};
      }
    }
  }
}
