import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkBrief } from "../src/check.ts";
import { checkDraft, comparisonText } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";
import { inspectLatest, type Trial } from "../web/inspection.ts";

const read = (path: string) => readFileSync(new URL("../" + path,import.meta.url),"utf8");
const company = (t: string): Company => JSON.parse(read("public/snapshot/" + t + ".json")).company;
const original: Trial = JSON.parse(read("public/experiment.json"));
const later: Trial = JSON.parse(read("public/follow-up.json"));

it("compares the 104 recorded figures in order and distinguishes counts and bounds", () => {
  let equal = 0, different = 0, counts = 0, bounds = 0;
  for (const record of original.companies) {
    for (const run of Object.values(record.briefs)) {
      const report = checkDraft(run.text,company(record.ticker));
      expect(report.warning).toBeTruthy();
      expect(report.figures.map(f => f.raw)).toEqual(run.report.figures.map(f => f.raw));
      expect(report.summary.unsupported).toBe(run.report.summary.figures);
      for (const [i, live] of report.figures.entries()) {
        const old = run.report.figures[i];
        if (old.matched?.startsWith("10-K Item 1")) {
          expect(live.cell).toBeUndefined();
          counts++;
          continue;
        }
        expect(live.cell).toMatchObject({currency:"USD", period:"annual", basis:"as filed"});
        expect(live.cell!.inputs[0].periodEnd).toBe(live.cell!.periodEnd);
        expect(live.cell!.fiscalYear).toBe(live.fiscalYear);
        if (old.context.includes("under 30%")) {
          expect(live.comparison).toBe("different");
          expect(live.cell?.display).toBe("28.6%");
          bounds++;
        } else {
          expect(live.comparison).toBe(old.status === "verified" ? "equal" : "different");
          if (live.comparison === "equal") equal++;
          else different++;
        }
      }
    }
  }
  expect({equal,different,counts,bounds}).toEqual({equal:81,different:20,counts:2,bounds:1});
});

it("keeps the second set separate and scores its unedited recordings with the same scorer", () => {
  expect(original.companies).toHaveLength(4);
  expect(later.ranAt).toBe("2026-12-14");
  expect(later.companies.map(c => [c.ticker,...Object.values(c.briefs).map(b => [b.report.summary.verified,b.report.summary.figures])]))
    .toEqual([["CLS",[3,8],[17,17]],["LAZR",[7,10],[18,19]],["ANET",[8,14],[19,19]]]);
  for (const record of later.companies) for (const [key, run] of Object.entries(record.briefs)) {
    const text = read("runs/" + record.ticker + "/" + key + ".md");
    const c = company(record.ticker);
    expect(run.text).toBe(text);
    expect(checkBrief(text,c).summary).toEqual(run.report.summary);
    expect(checkDraft(text,c).figures.some(f => f.cell?.fiscalYear === run.latestYearQuoted)).toBe(true);
  }
  const miss = later.companies.flatMap(c => c.briefs.v2.report.figures.filter(f => f.status === "wrong"));
  expect(miss).toHaveLength(1);
  expect(miss[0].raw).toBe("+8.1%");
  expect(miss[0].expected).toContain("FY2024 Revenue change vs prior year 8.0%");
});

it("distinguishes an omitted year from an incorrect figure", () => {
  const c = company("CLS");
  const run = later.companies.find(c => c.ticker === "CLS")!.briefs.v1;
  const current = inspectLatest(c,run)!;
  expect(current).toMatchObject({year:2025, previousYear:2024, claim:{raw:"$9.65B",status:"verified"},
    filing:{filed:"2026-02-27"}, revenue:{text:"$12.39B"}, growth:{text:"+28.5%"}});
  expect(run.text).toContain(current.omission);
  expect(inspectLatest(c,{...run,text:run.text.replace(current.omission,"")})).toBeUndefined();
  expect(checkDraft(current.revision,c).summary.verified).toBe(1);
});

it.each([
  ["Mercury posted US$912.0M in FY2025 revenue.", ["Revenue"]],
  ["Revenue for fiscal 2025 came in at USD 912 million, up 9.2%.", ["Revenue","Revenue growth"]],
  ["Mercury's revenue rose 9.2% to $912.0M in FY2025.", ["Revenue growth","Revenue"]],
  ["FY2025 revenues totaled $912.0M.", ["Revenue"]],
] as const)("names the same annual cells in ordinary wording: %s", (text, labels) => {
  const report = checkDraft(text,company("MRCY"));
  expect(report.summary.verified).toBe(labels.length);
  expect(report.figures.map(f => f.cell?.label)).toEqual(labels);
  for (const f of report.figures) {
    expect(comparisonText(f)).toContain("(year ended June 27, 2025, USD, annual, as filed)");
    expect(f.cell?.fiscalYear).toBe(2025);
  }
});

it("keeps the sign of a figure in a parenthetical aside", () => {
  const c = company("LAZR");
  const text = read("runs/LAZR/v2.md");
  const rows = checkDraft(text,c).figures.filter(f => f.cell?.label === "Gross profit");
  expect(rows.map(f => [f.raw, f.comparison, f.cell!.fiscalYear])).toEqual([
    ["-$78.2M", "equal", 2025], ["-$25.7M", "equal", 2024],
  ]);
  for (const f of rows) expect(text.slice(f.start,f.end)).toBe(f.raw);
});

it("requires one identifiable fiscal year and the actual date when supplied", () => {
  const c = company("MRCY");
  const find = (text: string) => checkDraft(text,c).figures[0].cell;
  expect(find("FY2024 and FY2025 revenue was $912M.")).toBeUndefined();
  expect(find("FY2025 revenue was $912M for the year ended June 27, 2025.")?.periodEnd).toBe("2025-06-27");
  expect(find("FY2025 revenue was $912M for the year ended June 28, 2025.")).toBeUndefined();
});
