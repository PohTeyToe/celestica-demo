// Use the same drafts and frozen filings for each reader. No checkout,
// installs or network calls. Only the reader code changes between runs.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkDraft, type DraftFigure } from "../src/draft-check.ts";
import { EXAMPLES } from "../src/examples.ts";
import type { Company } from "../src/model.ts";

const plain = (row?: DraftFigure) => row?.status==="same" && !row.unread?.length;
const unchecked = (row: DraftFigure) => row.status==="no_cell" || !!row.unread?.length;
const agrees = (rows:DraftFigure[],codes:string) => rows.length===codes.length &&
  rows.every((r,i)=>codes[i]==="N" ? unchecked(r) : r.status[0]===codes[i].toLowerCase());

const read = (file: string) => JSON.parse(readFileSync(file,"utf8"));
const accounts = new Map<string,Company>(EXAMPLES.map(({ticker})=>[ticker,read("public/snapshot/"+ticker+".json").company]));
const sets = ["review-sentences","seller-sentences","seller-emails","seller-lists"];
// The reviews label the intended year. Review 12 identifies the input
// fact, while later reviews name the derived measure on percentage rows.
type Sample = [ticker:string,draft:string,kind:string,labels:[string,string][]];
const samples = new Map<string,Sample[]>();
const earlier: [string,string,string,string,string,string,Sample[3]][] = read("test/fixtures/review-12.json");
samples.set("review-12",earlier.map(([,ticker,kind,ordinary,,text,labels])=>
  [ticker,text,ordinary ? kind === "edge" ? "list" : kind : "",labels]));
const latest: [string,string,string,string,Sample[3]][] = read("test/fixtures/review-13.json");
samples.set("review-13",latest.map(([,ticker,kind,text,labels])=>{
  const family = kind.split("/")[1];
  return [ticker,text,family === "table" ? "list" : family,labels];
}));
for (const name of ["review-14","review-15"]) {
  const rows: typeof latest = read("test/fixtures/"+name+".json");
  samples.set(name,rows.map(([,ticker,kind,text,labels])=>[ticker,text,
    /^email\/one-?wrong$/.test(kind) ? "oneWrong" : kind.endsWith("same-paragraph") ? "people" : kind.split("/")[0],labels]));
}
for (const set of ["field-emails","field-lists","context"]) {
  const inputs: [string,string,string][] = read("test/fixtures/"+set+".json");
  samples.set(set,inputs.map(([ticker,text,codes],i)=>{
    const figures = text.match(/-?\$[\d,.]*\d[BM]|[\d.]+%/g) ?? [];
    if (figures.length !== codes.length) throw Error("Check labels for "+text);
    const email = set === "context" ? i<20 : set === "field-emails";
    return [ticker,text,email ? "email" : "list",figures.map((raw,i)=>[raw,codes[i]])];
  }));
}

function measureLayout(version:string, check:typeof checkDraft) {
  for (const [set,drafts] of samples) {
    const correct:Record<string,number[]> = {email:[0,0],list:[0,0],sentence:[0,0],oneWrong:[0,0],adv:[0,0],people:[0,0]};
    let wrong = 0, missing = 0, caught = 0, errors = 0, extra = 0;
    for (const [ticker,text,kind,labels] of drafts) {
      const {figures} = check(text,accounts.get(ticker)!);
      for (const [raw,label] of labels) {
        if (!label) continue;
        const index = figures.findIndex(f=>f.raw === raw || f.raw.replace(/^- /,"") === raw);
        const row = index < 0 ? undefined : figures.splice(index,1)[0];
        if (!row) missing++;
        const [truth,measure,year] = label.split(":");
        const key = set !== "review-12" && row?.cell?.unit === "percent"
          ? row.cell.label.toLowerCase().replaceAll(" ","_") : row?.metric;
        const right = truth === "T" && (!measure || key === measure && row?.fiscalYear === Number(year));
        if (!right && plain(row)) wrong++;
        if (truth === "F" && kind !== "adv") {
          errors++;
          if (row?.status === "different") caught++;
        }
        if (truth === "T" && correct[kind]) {
          correct[kind][1]++;
          if (right && row?.status === "same") correct[kind][0]++;
        }
      }
      extra += figures.length;
      wrong += figures.filter(plain).length;
    }
    const totals = Object.entries(correct).filter(([,n])=>n[1]).map(([kind,n])=>kind+" "+n.join("/"));
    console.log(version,set,...totals,"wrong greens",wrong,"caught",caught+"/"+errors,"missing",missing,"extra",extra);
  }
}

function measureClaims(version:string,check:typeof checkDraft) {
  const cases:[string,number,string,string,string][] = read("test/fixtures/claims-19.json");
  for (const [group,inputs] of [["seller",cases.slice(0,120)],["boundary",cases.slice(120)]] as const) {
    let celled=0,wrong=0,caught=0,errors=0,exact=0;
    for (const [ticker,,,expected,text] of inputs) {
      const {figures} = check(text,accounts.get(ticker)!);
      if (figures.every(f=>f.cell)) celled++;
      const actual = figures.map(f=>f.description.startsWith("Wrong direction.") ? "W" : f.status[0].toUpperCase()).join("");
      if (actual===expected) exact++;
      wrong+=figures.filter((f,i)=>plain(f) && expected[i]!=="S").length;
      for (const [i,s] of [...expected].entries()) if (s==="D" || s==="W") {
        errors++;
        if (figures[i]?.status==="different") caught++;
      }
    }
    console.log(version,"claims-19",group,"celled",celled+"/"+inputs.length,"wrong greens",wrong,
      "caught",caught+"/"+errors,"exact",exact+"/"+inputs.length);
  }
  const pairs:[string,string,string][] = read("test/fixtures/pairs-19.json");
  for (const kind of new Set(pairs.map(([name])=>name))) {
    const drafts = pairs.filter(([name])=>name===kind);
    const score = [1,2].map(i=>drafts.filter(pair=>{
      const {figures} = check(pair[i],accounts.get("CLS")!);
      return figures.length===1 && ((kind==="draft")===(i===1) ? unchecked(figures[0]) : figures[0].status==="same");
    }).length);
    console.log(version,"pairs-19",kind,"first",score[0]+"/10","second",score[1]+"/10");
  }
}

// Keep the reviewer's labels independent of the checker. Ten traps have
// a real cell whose value is different. They are outside the ordinary 50.
function measureSurround(version:string,check:typeof checkDraft) {
  const review: [string,string,string,string,[string,string][]][] = read("test/fixtures/review-16.json").drafts;
  let green=0, caught=0, trueCells=0, otherCell=0, missing=0;
  for (const [,ticker,kind,text,labels] of review) {
    const rows=check(text,accounts.get(ticker)!).figures;
    for (const [i,[,truth]] of labels.entries()) {
      const status=rows[i]?.status;
      if (!status) missing++;
      if (status==="same" && truth==="S") trueCells++;
      if (plain(rows[i]) && truth!=="S") green++;
      if (status==="different" && truth==="D") kind.startsWith("trap:") ? otherCell++ : caught++;
    }
  }
  console.log(version,"review-16 wrong greens",green,"caught",caught+"/50","true",trueCells+"/108","other cell",otherCell+"/10","missing",missing);
  const traps: [string,string,string,string][] = read("test/fixtures/traps-21.json").drafts;
  const refused=traps.filter(([,,ticker,text])=>{
    const rows=check(text,accounts.get(ticker)!).figures;
    return rows.length===1 && unchecked(rows[0]);
  });
  console.log(version,"builder traps without a plain check",refused.length+"/"+traps.length);
  const variants: [string,string,string,string][] = read("test/fixtures/perturbations-21.json").drafts;
  const matched=variants.filter(([,ticker,text,codes])=>{
    const rows=check(text,accounts.get(ticker)!).figures;
    return agrees(rows,codes);
  });
  console.log(version,"perturbations",matched.length+"/"+variants.length);
}

function measure(version: string, check: typeof checkDraft) {
  measureSurround(version,check);
  measureClaims(version,check);
  measureLayout(version,check);
  const fresh: [string,string][] = read("test/fixtures/context-20.json");
  for (const name of ["ordinary","pointing"]) {
    const cases = fresh.filter(([kind])=>(kind==="pointing")===(name==="pointing"));
    const passed = cases.filter(([,draft])=>{
      const rows = check(draft,accounts.get("CLS")!).figures;
      return rows.length===1 && (name==="pointing" ? unchecked(rows[0]) : rows[0].status==="same");
    });
    console.log(version,"context-20",name,passed.length+"/"+cases.length);
  }
  const cases: [string,string,string,string][] = read("test/fixtures/context-18.json");
  for (const group of ["qualified","neutral","loose"]) {
    const items = cases.filter(([,kind])=>kind===group);
    const matches = items.filter(([ticker,,draft,codes])=>{
      const rows = check(draft,accounts.get(ticker)!).figures;
      return agrees(rows,codes);
    });
    console.log(version,"context-18",group,matches.length+"/"+items.length);
  }
  const contexts: [string,string,string][] = read("test/fixtures/context-17.json");
  const blocked = [0,0], passed = [0,0];
  for (const [kind,position,words] of contexts) {
    const draft = position === "heading" ? words+"\n- FY2025 revenue: $12.39B" : "FY2025 revenue was $12.39B. "+words;
    const {figures} = check(draft,accounts.get("CLS")!);
    const neutral = kind === "neutral";
    const score = neutral ? passed : blocked;
    score[1]++;
    if (figures.length === 1 && (neutral ? figures[0].status==="same" : unchecked(figures[0]))) score[0]++;
  }
  console.log(version,"context-17 unchecked",blocked.join("/"),"neutral",passed.join("/"));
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
  for (const rev of ["5eb31af","76c5176","1a1a9eb","1a95b77","01265ab","cfcba06","6190633","61791fe","5076624"]) {
    const dir = mkdtempSync(join(tmpdir(),"celestica-reader-"));
    try {
      const files = execFileSync("git",["ls-tree","-r","--name-only",rev,"src","data"],{encoding:"utf8"})
        .split("\n").filter(f=>/^src\/(draft-[a-z-]+|examples|model|brief|check|filing-scopes)\.ts$|^data\/(regions|region-codes|currencies|filing-scopes|sec-issuers)\.json$/.test(f));
      for (const folder of ["src","data"]) mkdirSync(join(dir,folder));
      for (const file of files) writeFileSync(join(dir,file),execFileSync("git",["show",rev+":"+file]));
      measure(rev,(await import(pathToFileURL(join(dir,"src/draft-check.ts")).href)).checkDraft);
    } finally {
      rmSync(dir,{recursive:true,force:true});
    }
  }
}
measure("current",checkDraft);
