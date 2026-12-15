import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";

const cases: [string,string,string,string?][] = JSON.parse(readFileSync(new URL("./fixtures/greetings.json",import.meta.url),"utf8"));
it.each(cases)("%s reads the recipient separately from the subject — %s",(ticker,text,expected,other)=>{
  const {company} = JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8"));
  const {figures} = checkDraft(text,company);
  expect(figures.map(f=>f.status)).toEqual([...expected].map(s=>({S:"same",N:"no_cell",D:"different"}[s])));
  for (const f of figures) {
    expect(text.slice(f.start,f.end)).toBe(f.raw);
    if (other && f.status === "no_cell") expect(f.description).toContain(other);
  }
});
