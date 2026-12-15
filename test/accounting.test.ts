import { expect, it } from "vitest";
import { checkDraft, type DraftReport } from "../src/draft-check.ts";
import { account, drafts } from "./draft-fixtures.ts";

const breaks = /\r\n|[\r\n\u2028\u2029]/g;
const blank = /[\s\u200b]/u;
const token = "zorblat";

// Reproducible mixtures with and without financial claims. No vocabulary
// shared with the checker is needed to find a gap or an overlap.
function* corpus() {
  yield* drafts();
  const company = account("CLS");
  let seed=0x243f6a88;
  const pick = (list:string[])=>list[(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%list.length];
  for (let i=0;i<3000;i++) {
    const lines=[];
    for (let j=0;j<1+i%8;j++) {
      const content=pick(["FY25 revenue was $12.39B.","Revenue: $11B","FY2025 net income was $832.5M.",
        "FY25","FY24:","", "","Quendry","glorfin only","Vexlum:","Zyrix!","Hi Dana,","Thanks.",
        "## Vextrum","Projections","Jabil, Inc.","In Floria, FY25 revenue was $12.39B."]);
      lines.push(pick(["","\t","  ","\u00a0","\u200b"])+pick(["","> ",">> ","",""])+
        pick(["","- ","1. ","📌 ","• ","","## ","","\t"])+content);
    }
    yield {id:"generated/"+i,company,text:lines.join(pick(["\n","\n\n","\r\n","\u2028","\n"]))};
  }
}

function quotes(r:DraftReport) {
  return [...r.unread.map(n=>n.text),...r.figures.flatMap(row=>row.unread ?? [])];
}
const green = (r:DraftReport)=>r.figures.some(row=>row.status==="same" && row.description.includes("Same as filing"));
const signature = (r:DraftReport)=>JSON.stringify([
  r.figures.map(row=>[row.status,row.metric,row.fiscalYear,row.cell?.value]),[...new Set(quotes(r))].sort(),green(r)
]);

// Audit original UTF-16 offsets independently of the reader's line splitter.
// A sentence shared by several amounts owns its words just once.
function covered(text:string,r:DraftReport) {
  const counts=new Uint8Array(text.length);
  const owner=new Int32Array(text.length).fill(-1);
  const pending=quotes(r).sort();
  const actual:string[]=[];
  for (const s of r.spans) {
    if (s.start<0 || s.end>text.length || s.end<=s.start) return false;
    if (s.kind==="core" && !r.figures[s.row!]?.cell) return false;
    if (s.kind==="core") owner.fill(s.row!,s.start,s.end);
    if (s.kind==="unread") actual.push(text.slice(s.start,s.end));
    else if (s.kind!=="core" && s.kind!=="neutral") return false;
    for (let i=s.start;i<s.end;i++) if (++counts[i]>1) return false;
  }
  if (JSON.stringify(actual.sort())!==JSON.stringify(pending)) return false;
  for (const n of r.unread) if (text.slice(n.offset,n.offset+n.text.length)!==n.text) return false;
  if (r.summary.unread!==pending.length) return false;
  const unmarked=text.replace(/^[ \t\u00a0\u200b]*(?:>[ \t\u00a0\u200b]*)*/gm,m=>" ".repeat(m.length));
  for (const [index,row] of r.figures.entries()) {
    if (text.slice(row.start,row.end)!==row.raw) return false;
    if (row.cell) for (let i=row.start;i<row.end;i++) {
      if (!blank.test(unmarked[i]) && owner[i]!==index) return false;
    }
  }
  for (let i=0;i<text.length;i++) if (!blank.test(unmarked[i]) && counts[i]!==1) return false;
  return true;
}

it("accounts for every character once, keeps green global and preserves results through layout changes",()=>{
  const totals={coverage:0,green:0,layout:0,insertion:0};
  const misses={...totals};
  const failures:string[]=[];
  function verify(rule:keyof typeof totals,ok:boolean,where:string) {
    totals[rule]++;
    if (!ok && ++misses[rule]<=5) failures.push(rule+" "+where);
  }
  for (const {text,id,company} of corpus()) {
    const read=(s:string)=>checkDraft(s,company);
    const r=read(text);
    verify("coverage",covered(text,r),id);
    const allRead=quotes(r).length===0;
    verify("green",r.figures.every(row=>row.status!=="same" ||
      row.description.includes("Same as filing")===allRead),id);
    const before=signature(r);
    for (const prefix of ["\t","    ","> "]) {
      const changed=prefix+text.replace(breaks,b=>b+prefix);
      verify("layout",signature(read(changed))===before,id+" "+JSON.stringify(prefix));
    }
    if (!allRead) continue;
    let start=0;
    for (const stop of text.matchAll(/\r\n|[\r\n\u2028\u2029]|$/g)) {
      const end=stop.index;
      const positions = text.slice(start,end).trim() ? [start,end] : [start];
      for (const at of positions) {
        const result=read(text.slice(0,at)+" "+token+" "+text.slice(at));
        verify("insertion",!green(result) && quotes(result).some(s=>s.includes(token)),id+" at "+at);
      }
      start=end+stop[0].length;
    }
  }
  console.log({totals,misses});
  expect(failures).toEqual([]);
},600_000);
