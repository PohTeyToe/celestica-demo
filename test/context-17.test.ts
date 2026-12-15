import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (path:string) => JSON.parse(readFileSync(new URL("../"+path+".json",import.meta.url),"utf8"));
const company: Company = read("public/snapshot/CLS").company;
const examples: [string,string,string][] = read("test/fixtures/context-17");
it.each(examples)("context %s %s %s",(kind,position,words)=>{
  const text = position === "heading" ? words+"\n- FY2025 revenue: $12.39B" : "FY2025 revenue was $12.39B. "+words;
  const {figures} = checkDraft(text,company);
  expect(figures).toMatchObject([{raw:"$12.39B",status:kind === "neutral" ? "same" : "no_cell"}]);
  if (kind === "neutral") expect(figures[0].description).toContain("Celestica · FY2025 Revenue (year ended December 31, 2025, USD, annual, as filed)");
});
