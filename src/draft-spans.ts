import type { Note } from "./draft-words.ts";
import { source } from "./draft-surround.ts";

export type Span = {start:number; end:number; kind:"core"|"neutral"|"unread"; row?:number};

// The parser can accept specific intervals, never discard a line. Walk
// the original source once, emitting everything between those intervals
// as unread. Only layout prefixes and whitespace have no words to cover.
export function accounting(draft:string) {
  const ranges:Span[]=[];
  const text=draft.replace(/^[^\S\r\n\u2028\u2029\u0085]*(?:[\u200b \t\u00a0]*>)*[\u200b \t\u00a0]*/gm,
    prefix=>" ".repeat(prefix.length));
  const neutral = ({text,offset}:Note)=>ranges.push({start:offset,end:offset+text.length,kind:"neutral"});
  function claim(start:number,end:number,row:number,amounts:number[],aside:Note[]) {
    let i=0;
    function core(until:number) {
      while (i+1<amounts.length && amounts[i+1]<until) {
        if (amounts[i+1]>start) ranges.push({start,end:amounts[i+1],kind:"core",row:row+i});
        start=amounts[++i];
      }
      if (start<until) ranges.push({start,end:until,kind:"core",row:row+i});
    }
    for (const n of aside) {
      core(n.offset);
      start=n.offset+n.text.length;
      if (source.test(n.text.replace(/\s+/g," "))) neutral(n);
      else ranges.push({start:n.offset,end:start,kind:"unread",row:row+i});
    }
    core(end);
  }
  function finish() {
    ranges.sort((a,b)=>a.start-b.start);
    const spans:Span[]=[];
    let index=0;
    for (const line of text.matchAll(/[^\r\n\u2028\u2029]+/g)) {
      let at=line.index+line[0].length-line[0].trimStart().length;
      const end=line.index+line[0].trimEnd().length;
      while (at<end) {
        while (ranges[index]?.end<=at) index++;
        const range=ranges[index];
        const inside=range && range.start<=at;
        const next=Math.min(end,inside ? range.end : range?.start ?? end);
        const raw=text.slice(at,next);
        const value=raw.trim();
        if (value) {
          const start=at+raw.indexOf(value);
          spans.push({start,end:start+value.length,kind:inside ? range.kind : "unread",row:inside ? range.row : undefined});
        }
        at=next;
      }
    }
    return spans;
  }
  return {text,neutral,claim,finish};
}
