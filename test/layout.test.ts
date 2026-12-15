import { expect, it } from "vitest";
import { checkDraft, type DraftFigure } from "../src/draft-check.ts";
import { drafts } from "./draft-fixtures.ts";

// Layout determines scope. Giving a line a role never accounts for the
// words on that line. Every in-scope phrase must be neutral or quoted.
const lines = /\r\n|[\r\n\u2028\u2029]/g;
const words = (r: DraftFigure) => new Set(r.unread ?? []);
const status = (r: DraftFigure) => [r.status,r.cell?.label,r.cell?.fiscalYear,r.cell?.value];
const same = (a:unknown,b:unknown) => JSON.stringify(a)===JSON.stringify(b);
const title = "ZORBLAT QUENDRY";
const formats = {tab:"\t", spaces:"    ", reply:"> "};
const titles = {plain:title, colon:title+":", markdown:"## "+title};

// Insert in the body, leaving actual address and subject headers first.
// A single To/From directly attached to prose can itself be a lead-in.
function bodyStart(text:string) {
  const match = text.match(/^(?:[ \t]*(?:subject|re|from|to):[^\r\n\u2028\u2029]*(?:\r\n|[\r\n\u2028\u2029]|$))+/i);
  if (!match) return 0;
  const end = match[0].length;
  if (/^\s*(?:to|from):/i.test(text) && match[0].split(lines).length===2 &&
      !/^\s*(?:[\r\n\u2028\u2029]|hi\b|dear\b|hello\b)/i.test(text.slice(end))) return 0;
  return end;
}

for (const property of ["layout","titles","banner"] as const) {
  it(property+" preserves every fixture comparison and accounts for each line",()=>{
    let attempts=0, failed=0, rows=0;
    const failures:string[]=[];
    const counts:Record<string,number>={};
    for (const {id,text,company} of drafts()) {
      const read = (s:string)=>checkDraft(s,company).figures;
      const original=read(text);
      const at=bodyStart(text);
      const insert = (prefix:string)=>text.slice(0,at)+(at ? "\n\n" : "")+prefix+"\n\n"+text.slice(at);
      function verify(shape:string, draft:string, before:DraftFigure[], added?:string) {
        attempts++;
        const after=read(draft);
        rows+=before.length;
        const mismatch = before.findIndex((row,i)=>{
          const result=after[i];
          if (!result || !same(status(row),status(result))) return true;
          const a=words(row), b=words(result);
          if ([...a].some(q=>!b.has(q))) return true;
          if (!added) return a.size!==b.size;
          return !!row.cell && (!b.has(added) ||
            property==="banner" && [...b].some(q=>/^Hi Dana,?$/i.test(q) && !a.has(q)));
        });
        if (mismatch<0 && before.length===after.length) return;
        failed++;
        counts[shape]=(counts[shape]??0)+1;
        if (failures.length<6) failures.push([id,shape,mismatch+1,JSON.stringify(text.slice(0,220)),
          JSON.stringify(before[mismatch]?.unread),JSON.stringify(after[mismatch]?.unread)].join(" "));
      }
      if (property==="layout") {
        for (const [shape,prefix] of Object.entries(formats)) {
          verify(shape,prefix+text.replace(lines,s=>s+prefix),original);
        }
      } else if (property==="titles") {
        for (const [shape,value] of Object.entries(titles)) verify(shape,insert(value),original,value);
      } else {
        // Keep existing greetings and all other text in place. Compare
        // with the identical address before inserting a banner above it.
        const hello="Hi Dana,";
        verify("banner",insert(title+"\n\n"+hello),read(insert(hello)),title);
      }
    }
    console.log({property,attempts,rows,failed,counts});
    expect(attempts).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  },180_000);
}
