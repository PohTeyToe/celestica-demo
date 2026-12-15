// Use the same drafts and frozen filings for each reader. No checkout,
// installs or network calls. Only the reader code changes between runs.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkDraft } from "../src/draft-check.ts";
import { EXAMPLES } from "../src/examples.ts";
import type { Company } from "../src/model.ts";

const read = (file: string) => JSON.parse(readFileSync(file,"utf8"));
const accounts = new Map<string,Company>(EXAMPLES.map(({ticker})=>[ticker,read("public/snapshot/"+ticker+".json").company]));
const sets = ["review-sentences","seller-sentences","seller-emails","seller-lists"];
// Count ordinary true figures separately from false matches. The review's
// list denominator includes its table probes. Labels stay in source order,
// so a signature phone or a list marker can never become a financial row.
type Sample = [ticker:string,draft:string,ordinary:boolean,labels:[string,string][]];
const samples = new Map<string,Sample[]>();
const review: [string,string,string,string,string,string,[string,string][]][] = read("test/fixtures/review-12.json");
for (const [,ticker,kind,ordinary,,text,labels] of review) {
  const set = kind === "edge" ? "list" : kind;
  if (!samples.has(set)) samples.set(set,[]);
  samples.get(set)!.push([ticker,text,!!ordinary,labels.filter(([,label])=>label)]);
}
for (const set of ["field-emails","field-lists"]) {
  const inputs: [string,string,string][] = read("test/fixtures/"+set+".json");
  samples.set(set,inputs.map(([ticker,text,codes])=>{
    const figures = text.match(/\$[\d,.]*\d[BM]|[\d.]+%/g) ?? [];
    if (figures.length !== codes.length) throw Error("Check labels for "+text);
    return [ticker,text,true,figures.map((raw,i)=>[raw,codes[i]])];
  }));
}

function measureLayout(version:string, check:typeof checkDraft) {
  for (const [set,drafts] of samples) {
    let total = 0, cells = 0, wrong = 0;
    for (const [ticker,text,ordinary,labels] of drafts) {
      const {figures} = check(text,accounts.get(ticker)!);
      let offset = 0;
      for (const [raw,label] of labels) {
        const row = figures.find(f=>f.start >= offset && f.raw === raw);
        if (!row) throw Error(version+" missed "+raw+" in "+text);
        offset = row.end;
        if (label[0] !== "T" && row.status === "same") wrong++;
        if (ordinary && label[0] === "T") {
          total++;
          if (row.cell) cells++;
        }
      }
    }
    console.log(version,set,wrong+" wrong greens",cells+"/"+total+" correct figures with cells");
  }
}

function measure(version: string, check: typeof checkDraft) {
  measureLayout(version,check);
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
  for (const rev of ["5eb31af","76c5176","1a1a9eb"]) {
    const dir = mkdtempSync(join(tmpdir(),"celestica-reader-"));
    try {
      const files = ["draft-check","draft-grammar","examples","model","brief","check"].map(f=>"src/"+f+".ts");
      if (rev === "1a1a9eb") files.push("src/draft-mail.ts","data/sec-issuers.json");
      for (const folder of ["src","data"]) mkdirSync(join(dir,folder));
      for (const file of files) writeFileSync(join(dir,file),execFileSync("git",["show",rev+":"+file]));
      measure(rev,(await import(pathToFileURL(join(dir,"src/draft-check.ts")).href)).checkDraft);
    } finally {
      rmSync(dir,{recursive:true,force:true});
    }
  }
}
measure("current",checkDraft);
