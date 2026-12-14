import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wordCount } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";
import { inspect, topics, type Topic, type Trial } from "../web/inspection.ts";

const trial: Trial = JSON.parse(readFileSync(new URL("../public/experiment.json", import.meta.url), "utf8"));
const mercury: Company = JSON.parse(readFileSync(new URL("../public/snapshot/MRCY.json", import.meta.url), "utf8")).company;
const original = trial.companies.find(c => c.ticker === mercury.ticker)!.briefs.v1;

describe("Inspecting the December Mercury draft", () => {
  it.each([
    ["rev", "$989M", "$912.0M", "$77M"],
    ["rev_g", "+18%", "+9.2%", "8.8 points"],
    ["ni", "$27M", "-$37.9M", "$37.9M"],
  ] as const)("binds %s to the quoted year and checks the revision", (key, raw, filed, difference) => {
    const initial = inspect(mercury, original, key, false)!;
    expect(initial).toMatchObject({ displayed: raw, year: 2025, match: false, highlight: difference });
    expect(initial.source.text).toBe(filed);
    expect(wordCount([initial.title,initial.highlight,initial.end].join(" "))).toBeLessThan(12);
    const fixed = inspect(mercury, original, key, true)!;
    expect(fixed).toMatchObject({displayed: filed, match: true});
    expect(checkDraft(fixed.text,mercury).summary.verified).toBe(1);
  });

  it("rechecks the combined excerpt as each line is corrected", () => {
    const keys = Object.keys(topics) as Topic[];
    for (let fixed = 0; fixed <= keys.length; fixed++) {
      const text = keys.map((key, i) => inspect(mercury, original, key, i < fixed)!.text).join("\n");
      const report = checkDraft(text,mercury);
      expect(report.figures.map(f => f.comparison)).toEqual(keys.map((_,i) => i < fixed ? "equal" : "different"));
      // The original approximation marks turn the whole excerpt amber.
      expect(report.summary.unsupported).toBe(fixed < keys.length ? keys.length : 0);
    }
  });

  it("doesn't silently substitute the latest available year or a changed quotation", () => {
    const missing = {...mercury, facts: mercury.facts.filter(f => f.fiscalYear !== original.latestYearQuoted)};
    expect(inspect(missing,original,"rev",true)).toBeUndefined();
    expect(inspect(mercury,{...original,text: original.text.replace("$989M","$998M")},"rev",false)).toBeUndefined();
  });

  it("keeps the historical results separate from the live check", () => {
    const calls = new Set(trial.companies.flatMap(c => c.briefs.v2.toolCalls.map(t => t.tool)));
    expect([...calls].sort()).toEqual(["get_filing_excerpt", "get_financials", "list_companies"]);
    expect(trial.companies.every(c => c.latestFiscalYear === c.briefs.v1.latestYearQuoted+1)).toBe(true);
    expect(trial.totals.v2).toMatchObject({ citationsResolved: 82, citations: 85 });
  });
});

describe("Direction and sign in the live draft", () => {
  it("doesn't accept conflicting direction words or a conflicting explicit sign", () => {
    for (const s of ["FY2025 revenue fell +9.2%.", "FY2025 revenue rose then fell 9.2%.", "FY2025 revenue fell then rose 9.2%."]) {
      expect(checkDraft(s,mercury).figures[0].status).toBe("unsupported");
    }
  });
  it("doesn't pass an unsigned increase against a negative change", () => {
    expect(checkDraft("FY2024 revenue change was 14.2%.",mercury).figures[0].status).toBe("wrong");
    expect(checkDraft("FY2024 revenue fell 14.2%.",mercury).figures[0].status).toBe("verified");
  });
});
