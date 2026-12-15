import { expect, it } from "vitest";
import { checkDraft, type DraftFigure } from "../src/draft-check.ts";
import { drafts } from "./draft-fixtures.ts";

const token = "zorblat quendry";
const quotes = (row: DraftFigure & {unread?: string[]}) => row.unread ?? [];

function variants(text: string, row: DraftFigure) {
  // Anchor to the reader's own sentence, even when an amount repeats.
  const start = text.replace(/\s/g," ").lastIndexOf(row.context.replace(/\s/g," "), row.start);
  if (start < 0 || start + row.context.length < row.end) throw Error("Missing sentence in "+text);
  const end = start + row.context.length;
  const breaks = /(?:\r?\n|[\r\u2028\u2029])[ \t]*(?:\r?\n|[\r\u2028\u2029])/g;
  const gap = [...text.slice(0,start).matchAll(breaks)].at(-1);
  const block = gap ? gap.index + gap[0].length : 0;
  const add = (at: number, words: string) => text.slice(0,at)+words+text.slice(at);
  return {
    start: add(start, token+", "),
    end: add(end, ", "+token),
    parentheses: add(end, " ("+token+")"),
    previous: add(start, token+". "),
    next: add(end, ". "+token),
    heading: add(block, "## "+token+"\n"),
    subject: "Subject: "+token+"\n"+text,
    pointer: text+"\n\nThese figures are "+token+".",
    outside: text+"\n\n"+token+".",
  };
}

it("quotes unknown words everywhere in scope without changing the filing comparison", () => {
  const failures: string[] = [];
  const counts: Record<string,number> = {};
  let eligible = 0, insertions = 0;
  for (const {id,text,company} of drafts()) {
    const read = (draft: string) => checkDraft(draft,company);
    for (const [i,row] of read(text).figures.entries()) {
      if (!row.cell || quotes(row).length) continue;
      eligible++;
      for (const [position,draft] of Object.entries(variants(text,row))) {
        insertions++;
        const {figures,nearby} = read(draft);
        const result = figures[i];
        const shown = result?.description.includes(token) ||
          result?.description.includes("Nearby text not read.") && nearby.some(n=>n.text.includes(token));
        const unchanged = result?.status === row.status && result.raw === row.raw &&
          result.cell?.label === row.cell.label && result.cell.fiscalYear === row.cell.fiscalYear &&
          result.cell.value === row.cell.value;
        const ok = position === "outside"
          ? unchanged && !quotes(result).length && result.description === row.description
          : unchanged && quotes(result).some(s => s.includes(token)) && shown;
        if (!ok) {
          counts[position] = (counts[position] ?? 0)+1;
          failures.push(id+" row "+(i+1)+" "+position+" "+JSON.stringify(draft)+" => "+result?.description);
        }
      }
    }
  }
  console.log({eligible,insertions,failed:failures.length,counts});
  expect(eligible).toBeGreaterThan(0);
  expect(failures.slice(0,10)).toEqual([]);
}, 300_000);
