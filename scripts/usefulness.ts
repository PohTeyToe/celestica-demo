// Use the same drafts and frozen filings for all three readers. No checkout,
// installs or network calls. Only the reader code changes between runs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkDraft } from "../src/draft-check.ts";
import { EXAMPLES } from "../src/examples.ts";
import type { Company } from "../src/model.ts";

const read = (file: string) => JSON.parse(readFileSync(file,"utf8"));
const accounts = new Map<string,Company>(EXAMPLES.map(({ticker})=>[ticker,read("public/snapshot/"+ticker+".json").company]));
const sets = ["review-sentences","seller-sentences","seller-emails","seller-lists"];
function measure(version: string, check: typeof checkDraft) {
  for (const set of sets) {
    const drafts: [string,string][] = read("test/fixtures/"+set+".json");
    let figures = 0, cells = 0, rows = 0;
    for (const [ticker,text] of drafts) {
      // These fixtures use one $ or % per financial figure. A stray date
      // fragment or numbered bullet from an older reader is not a claim.
      figures += text.match(/[$%]/g)?.length ?? 0;
      const report = check(text,accounts.get(ticker)!);
      rows += report.figures.length;
      cells += report.figures.filter(f=>f.cell && /[$%]/.test(f.raw)).length;
    }
    console.log(version,set,drafts.length+" drafts",cells+"/"+figures+" financial figures with cells",rows+" rows");
  }
}

if (process.argv.includes("--history")) {
  for (const rev of ["5eb31af","76c5176"]) {
    const dir = mkdtempSync(join(tmpdir(),"celestica-reader-"));
    try {
      for (const file of ["draft-check","draft-grammar","examples","model","brief","check"]) {
        writeFileSync(join(dir,file+".ts"),execFileSync("git",["show",rev+":src/"+file+".ts"]));
      }
      measure(rev,(await import(pathToFileURL(join(dir,"draft-check.ts")).href)).checkDraft);
    } finally {
      rmSync(dir,{recursive:true,force:true});
    }
  }
}
measure("current",checkDraft);
