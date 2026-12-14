import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBrief, draftEmail, verifyFigure } from "../src/brief.ts";
import { matchesAtPrecision } from "../src/check.ts";
import type { DraftStatus } from "../src/draft-check.ts";
import { checkWithScope as checkDraft, probe } from "./scope.ts";
import { EXAMPLES } from "../src/examples.ts";
import type { Company } from "../src/model.ts";

function snapshot(ticker: string): Company {
  return JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`, import.meta.url), "utf8")).company;
}

const mercury = snapshot("MRCY");
const verdict: Record<string, DraftStatus> = { V: "verified", W: "wrong", U: "unsupported" };

// One result per amount, in source order. Also check what the editor will select.
function suite(name: string, cases: [string, string][]) {
  describe(name, () => {
    it.each(cases)("%s", (sentence, expected) => {
      const report = checkDraft(sentence, mercury);
      if (/^V+$/.test(expected)) probe(sentence, mercury);
      expect(report.figures.map(f => f.status)).toEqual([...expected].map(code => verdict[code]));
      for (const f of report.figures) expect(sentence.slice(f.start, f.end)).toBe(f.raw);
    });
  });
}

suite("Mercury filing checks", [
  ["FY2024 revenue was $912.0M.", "W"],
  ["FY2025 revenue was $835.3M.", "W"],
  ["FY2025 net profit was $37.9M.", "W"],
  ["FY2025 net loss was $37.9M.", "V"],
  ["FY2025 revenue grew 9.2%.", "V"],
  ["FY2025 revenue fell 9.2%.", "W"],
  ["FY2025 revenue was 912%.", "U"],
  ["FY2025 revenue was $0.912B.", "V"],
  ["FY2025 revenue was $912B.", "W"],
  ["FY2025 revenue was $911M.", "W"],
  ["FY2025 revenue was $912.01M.", "W"],
  ["FY2025 revenue was $912.03M.", "W"],
  ["FY2025 revenue was $1B.", "V"],
  ["FY2025 revenue was $0B.", "U"],
  ["Apple FY2025 revenue was $912.0M.", "U"],
  ["ResMed FY2025 revenue was $912.0M.", "U"],
  ["Revenue looks healthy and the company is profitable.", ""],
  ["Calendar year 2025 revenue was $912.0M.", "U"],
  ["FY2025 revenue was EUR $912.0M.", "U"],
  ["FY2025 revenue was $912.0M CAD.", "U"],
  ["FY2025 net income was $37.9M profit, not a loss.", "W"],
  ["FY2025 revenue will be $912.0M.", "U"],
  ["FY2025 revenue was $912.0M per month.", "U"],
  ["FY2025 gross margin was $254.5M.", "U"],
  ["FY2025 operating margin was -$19.6M.", "U"],
  ["FY2025 net margin was -$37.9M.", "U"],
  ["FY2025 R&D as a share of revenue was $912.0M.", "U"],
  ["FY2025 net income was a profit of -$37.9M.", "U"],
  ["FY2025 net loss was $37.9M profit.", "U"],
  ["FY2025 gross margin was 27.9%.", "V"],
  ["FY2025 revenue was $0.9B.", "V"],
  ["FY2025 revenue was $0.91B.", "V"],
  ["FY2025 revenue was $912.1M.", "W"],
  ["FY2025 revenue was $912.02M.", "V"],
  ["FY2025-2026 revenue was $983.6M.", "U"],
  ["CY2025 revenue was $912.0M.", "U"],
  ["FY2025 revenue growth was -9.2%.", "W"],
  ["FY2025 revenue growth was 9.2%.", "V"],
  ["FY2025 revenue fell to $912.0M.", "W"],
  ["FY2025 revenue decreased from $835.3M to $912.0M.", "WW"],
  ["FY2025 revenue grew from $835.3M to $912.0M.", "VV"],
  ["FY2024 revenue growth was -14.2%.", "V"],
  ["FY2025 R&D as a share of revenue was 7.4%.", "V"],
  ["FY2025 R&D was 7.4% of revenue.", "V"],
]);
suite("Units, scope and direction", [
  ["FY2025 revenue was $0.912M.", "W"],
  ["FY2025 revenue was $912,020,000.", "V"],
  ["FY2025 revenue was $912,020,001.", "W"],
  ["FY2025 revenue was $912.0 billion.", "W"],
  ["FY2025 revenue was $912 thousand.", "W"],
  ["FY2025 gross profit was $912.0M.", "W"],
  ["FY2025 inventory was $67.6M.", "W"],
  ["FY2025 net income was -$19.6M.", "W"],
  ["FY2025 operating margin was -2.2%.", "V"],
  ["FY2025 operating margin was -4.2%.", "W"],
  ["FY2025 net margin was 4.2%.", "W"],
  ["FY2025 gross profit was 27.9%.", "U"],
  ["FY2025 gross margin was $27.9%.", "U"],
  ["FY2025 operating margin was -2.2 million percent.", "U"],
  ["FY2025 R&D was 7.4%.", "U"],
  ["FY2025 research and development was 7.4% of sales.", "V"],
  ["Capital spending was 2.2% of revenue in FY2025.", "V"],
  ["FY2025 revenue growth was $912M.", "U"],
  ["FY2025 revenue grew by $912.0M.", "U"],
  ["FY2025 revenue was $912M per share.", "U"],
  ["FY2025 revenue was $0.0B.", "U"],
  ["FY2025 revenue was -$0B.", "U"],
  ["FY2025 operating margin was -0%.", "U"],
  ["FY2026 operating margin was 0.0%.", "U"],
  ["FY2026 operating margin was 0.03%.", "V"],
  ["FY2025 net income was ($37.9M).", "V"],
  ["FY2025 net loss was +$37.9M.", "U"],
  ["FY2025 net income was a loss of $37.9M.", "V"],
  ["FY2025 net income was a profit of $37.9M.", "W"],
  ["FY2025 net profit was -$37.9M.", "U"],
  ["FY2025 net income was above negative $30M.", "W"],
  ["FY2025 net income was below negative $30M.", "V"],
  ["FY2025 revenue rose to $912.0M.", "V"],
  ["FY2025 revenue grew from 835% to $912M.", "UU"],
  ["FY2025 revenue grew from $1M to $912.0M.", "WU"],
  ["FY2025 revenue grew from $835.3M to $1B.", "VV"],
  ["FY2025 revenue grew from $835.3M to $900M.", "UW"],
  ["FY2024 revenue fell from $973.9M to $835.3M.", "VV"],
  ["FY2024 revenue grew from $973.9M to $835.3M.", "WW"],
  ["FY2024 revenue fell -14.2%.", "V"],
  ["FY2024 revenue grew -14.2%.", "U"],
  ["FY2025 revenue grew 9.2% from FY2023.", "U"],
  ["FY2025 revenue growth was 9.2% vs FY2024.", "V"],
  ["FY2025 revenue rose to $835.3M.", "W"],
  ["FY2021 revenue rose to $924.0M.", "U"],
]);

suite("Dates, issuers, currencies and multiple claims", [
  ["FY2025 revenue was USD $912.0M.", "V"],
  ["FY2025 revenue was $912.0M USD.", "V"],
  ["FY2025 revenue was CAD$912.0M.", "U"],
  ["FY2025 revenue was C$912.0M.", "U"],
  ["FY2025 revenue was €912.0M.", "U"],
  ["FY2025 revenue was $912.0M Canadian dollars.", "U"],
  ["FY2025 revenue was $912.0M in constant currency.", "U"],
  ["FY2025 revenue was probably $912.0M.", "U"],
  ["FY2025 forecast revenue was $912.0M.", "U"],
  ["FY2025 revenue is projected to reach $912.0M.", "U"],
  ["FY2025 revenue was expected to be $912.0M.", "U"],
  ["FY2025 adjusted revenue was $912.0M.", "U"],
  ["FY2025 North America revenue was $912.0M.", "U"],
  ["FY202S revenue was $983.6M.", "U"],
  ["FY20255 revenue was $983.6M.", "U"],
  ["FY205 revenue was $983.6M.", "U"],
  ["FY26 revenue was $983.6M.", "U"],
  ["FY2025/26 revenue was $983.6M.", "U"],
  ["Fiscal years 2025 to 2026 revenue was $983.6M.", "U"],
  ["FY2025–FY2026 revenue was $983.6M.", "U"],
  ["Revenue for Q4 FY2025 was $912M.", "U"],
  ["In calendar 2025, revenue was $912M.", "U"],
  ["Revenue was $983.6M last year.", "U"],
  ["FY2025 revenue was $983.6M in FY2026.", "U"],
  ["Revenue was $983.6M.", "V"],
  ["AAPL FY2025 revenue was $912.0M.", "U"],
  ["Apple S.A. FY2025 revenue was $912.0M.", "U"],
  ["Apple Inc. FY2025 revenue was $912.0M.", "U"],
  ["Apple's FY2025 revenue was $912.0M.", "U"],
  ["FY2025 revenue for Acme was $912.0M.", "U"],
  ["MRCY FY2025 revenue was $912M.", "V"],
  ["Mercury Systems’ FY2025 revenue was $912M.", "V"],
  ["FY2025 revenue was $912M and net income was -$37.9M.", "VV"],
  ["FY2025 revenue was $912M and net income was -$19.6M.", "VW"],
  ["FY2025 revenue was $912M and FY2024 revenue was $912M.", "VW"],
  ["FY2025 revenue was $912M. ResMed FY2025 revenue was $912M.", "VU"],
  ["FY2025 revenue was $912M and inventory was $912M.", "VW"],
  ["FY2025 revenue was $912M and gross margin was $254.5M.", "VU"],
  ["FY2025 revenue was $912M [FY2025, us-gaap:Revenues, 0001049521-25-000024].", "V"],
  ["FY2025 revenue was $912M [FY2025, us-gaap:InventoryNet, 0001049521-25-000024].", "U"],
  ["FY2025 revenue was $912M [FY2025, us-gaap:Revenues, 0001049521-25-000024; note].", "U"],
]);

it("never rounds a nonzero actual to a matched zero", () => {
  expect(matchesAtPrecision(0,0,-9,true)).toBe(true);
  const revenue = buildBrief(mercury, 2025).rows[0].main!;
  expect(verifyFigure({ ...revenue, text: "$0B" }).status).toBe("unverified");
  for (const value of [912020000,-0.0284,1]) {
    for (const zero of [0,-0]) expect(matchesAtPrecision(zero,value,-9,false)).toBe(false);
  }
});

it("requires USD cells even when the numeral matches", () => {
  const foreign = { ...mercury, facts: mercury.facts.map(f => ({...f, unit: "EUR"})) } as unknown as Company;
  expect(checkDraft("FY2025 revenue was $912M. FY2025 gross margin was 27.9%.",foreign).summary.unsupported).toBe(2);
});

it.each(EXAMPLES)("represents even small nonzero amounts faithfully for $ticker", ({ ticker }) => {
  const c = snapshot(ticker);
  for (const year of buildBrief(c).years) {
    const {rows} = buildBrief(c,year);
    for (const r of rows) for (const f of [r.main,r.side]) {
      if (f) expect(verifyFigure(f).status, ticker+" "+year+" "+f.text).toBe("verified");
    }
    const report = checkDraft(draftEmail(c,year),c);
    expect(report.figures.filter(f => f.status !== "verified")).toEqual([]);
    expect(report.summary.figures).toBeGreaterThan(0);
  }
});

suite("Soft wraps, headings and trailing qualifications", [
  ["FY2025 revenue was $912.0M\nCAD.", "U"],
  ["FY2025 revenue was $912.0M\r\nEUR.", "U"],
  ["FY2025 revenue was $912.0M\nper quarter.", "U"],
  ["FY2025 revenue was $912.0M\nfor Apple.", "U"],
  ["FY2025 revenue was $912.0M\nin calendar year 2025.", "U"],
  ["FY2025 revenue was $912.0M\nwill be.", "U"],
  ["Apple.\nFY2025 revenue was $912.0M.", "U"],
  ["FY2025 revenue was $912.0M.\n\nResMed:\nFY2025 revenue was $912.0M.", "VU"],
  ["FY2025 revenue was $912.0M. Not USD.", "U"],
  ["FY2025 revenue was $912.0M. Excluding services.", "U"],
  ["FY2025 net income was $37.9M\nloss.", "V"],
  ["FY2025 net income was $37.9M\nprofit.", "W"],
  ["FY2025 revenue was nine hundred and twelve million dollars.", "U"],
  ["FY2025 gross margin was twenty-seven percent.", "U"],
  ["Unknown division:\nFY2025 revenue was $912M. FY2025 gross margin was 27.9%.", "UU"],
  ["Apple:\nFY2025 revenue was $912M. FY2025 net loss was $37.9M.\nMRCY:\nFY2025 revenue was $912M.", "UUV"],
  ["CAD:\nFY2025 revenue was $912M. FY2025 net loss was $37.9M.\nUSD:\nFY2025 revenue was $912M.", "UUV"],
  ["FY2025:\nRevenue was $912M. Net loss was $37.9M.", "VV"],
  ["FY2025:\nRevenue was $983.6M. Net loss was $37.9M.", "WV"],
  ["Q1 FY2025:\nRevenue was $912M. Net loss was $37.9M.\nFY2025:\nRevenue was $912M.", "UUV"],
  ["FY2025 revenue was $912M. Not USD. FY2025 net loss was $37.9M.", "UU"],
  ["FY2025 revenue was $912M. FY2025 gross margin was 27.9%. Excluding services.", "VU"],
  ["MRCY:\nFY2025 revenue was $912M. FY2025 net loss was $37.9M.", "VV"],
  ["FY2025 revenue was $912M\nCAD\nFY2025 gross margin was 27.9%.", "UU"],
  ["FY2025 revenue was $912M. Apple.\nFY2025 revenue was $912M.", "UU"],
  ["FY2025 revenue was $912M\nFY2025 net income was $37.9M\nloss.", "VV"],
]);

suite("Ordinary annual statements and their twins", [
  ["MRCY reported FY2025 revenue of $912.0M.", "V"],
  ["AAPL reported FY2025 revenue of $912.0M.", "U"],
  ["MRCY reported FY2025 revenue of $835.3M.", "W"],
  ["FY2025 revenue totaled US$912.0M.", "V"],
  ["FY2025 revenue totaled US$912.0B.", "W"],
  ["FY2025 revenue was USD 912 million.", "V"],
  ["FY2025 revenue was EUR 912 million.", "U"],
  ["FY2025 revenue was USD 912 billion.", "W"],
  ["FY2025 revenue was USD 912,020,000.", "V"],
  ["FY2025 revenue was USD 912,020,001.", "W"],
  ["FY2025 revenue was 912 million.", "V"],
  ["FY2025 revenue was 912 billion.", "W"],
  ["In FY2025, Mercury Systems generated $912.0M in revenue.", "V"],
  ["In FY2025, Mercury Systems generated $912.0M in inventory.", "W"],
  ["In FY2025, Mercury Systems generated $835.3M in revenue.", "W"],
  ["In FY2025, Apple generated $912.0M in revenue.", "U"],
  ["FY2025 revenue was $912.0M, an increase of 9.2%.", "VV"],
  ["FY2025 revenue was $912.0M, an increase of 8.2%.", "UW"],
  ["FY2025 revenue was $912.0M, a decrease of 9.2%.", "UW"],
  ["FY2025 revenue was $1.2B, an increase of 9.2%.", "WU"],
  ["FY2024 revenue was $835.3M, a decrease of 14.2%.", "VV"],
  ["FY2025 revenue was $912.0M!", "V"],
  ["FY2025 revenue was $913.0M!", "W"],
  ["FY2025 net loss was 37.9 million dollars.", "V"],
  ["FY2025 net loss was 37.9 billion dollars.", "W"],
  ["FY2025 net profit was 37.9 million dollars.", "W"],
  ["Please discuss the FY2025 gross margin of 27.9%.", "V"],
  ["Please discuss the FY2025 gross margin of 28.9%.", "W"],
  ["Mercury Systems posted FY2025 revenue of $912M.", "V"],
  ["Mercury Systems posted FY2024 revenue of $912M.", "W"],
  ["FY2025 revenue came in at $912M.", "V"],
  ["FY2025 revenue came in at $912B.", "W"],
  ["FY2025 gross margin came in at USD 27.9%.", "U"],
  ["FY2025 revenue was $912M for the year ended 2025-06-27.", "V"],
  ["FY2025 revenue was $912M for the year ended 2025-12-31.", "U"],
]);

it.each(EXAMPLES)("checks the actual period end for $ticker", ({ ticker }) => {
  const c = snapshot(ticker);
  const f = c.facts.find(f => f.metric === "revenue" && f.fiscalYear === 2025)!;
  const sentence = "FY2025 revenue was $" + f.value.toLocaleString("en-US") + " for the year ended ";
  const correct = sentence + f.periodEnd + ".";
  probe(correct, c);
  expect(checkDraft(correct, c).figures.map(f => f.status)).toEqual(["verified"]);
  expect(checkDraft(sentence + "2025-01-01.", c).figures.map(f => f.status)).toEqual(["unsupported"]);
});

suite("A qualifier cannot be hidden by whitespace, a numeral or a citation", [
  ["FY2025 revenue was USD 912\r\nmillion.", "V"],
  ["FY2025 revenue was US$\r\n912 million.", "V"],
  ["FY2025 revenue was USD 912\r\nbillion.", "W"],
  ["FY2025 revenue was 912\nmillion\ndollars.", "V"],
  ["FY2025 revenue was USD 912 million dollars.", "V"],
  ["FY2025 revenue was USD 912 million euros.", "U"],
  ["FY2025 revenue was USD912 million.", "V"],
  ["FY2025 revenue was USD912 billion.", "W"],
  ["FY2025 revenue was $912M [FY2025, us-gaap:InventoryNet, 0001049521-25-000024] USD.", "U"],
  ["FY2025 revenue was USD [FY2025, us-gaap:InventoryNet, 0001049521-25-000024] $912M.", "U"],
  ["FY2025 revenue was $912M. For 3 months.", "U"],
  ["FY2025 revenue was $912M. For 6 months.", "U"],
  ["FY2025 revenue was $912M. Not USD 1.", "UU"],
  ["FY2025 revenue was $912M. Quarterly. FY2025 net loss was $37.9M.", "UU"],
  ["FY2025 revenue was $912M. Projected. FY2025 net loss was $37.9M.", "UU"],
  ["FY2025 revenue was $912M. NOT. FY2025 net loss was $37.9M.", "UU"],
  ["FY2025\nRevenue was $912M. Net loss was $37.9M.", "VV"],
  ["FY2025 revenue was $912M\nApple:\nFY2025 net loss was $37.9M.", "VU"],
  ["Acme 123:\nFY2025 revenue was $912M. FY2025 net loss was $37.9M.", "UUU"],
  ["CAD:\nFY2025 revenue was $912M.\nMRCY:\nUSD:\nFY2025 net loss was $37.9M.", "UV"],
  ["CAD:\nFY2025 revenue was $912M.\nMRCY:\nFY2025 net loss was $37.9M.", "UU"],
  ["Apple:\nFY2025 revenue was $912M.\nUSD:\nFY2025 net loss was $37.9M.", "UU"],
  ["Q1:\nFY2025 revenue was $912M.\nMRCY:\nFY2025 net loss was $37.9M.", "UU"],
  ["FY2025 revenue was $912M, an increase of -9.2%.", "UU"],
  ["FY2025 revenue was $912M, an increase of $9.2M.", "UU"],
  ["FY2025 revenue was $912M, an increase of 9.2%. Not USD.", "UU"],
]);

suite("Scope changes are specific to the qualifier", [
  ["FY2025 revenue was $0B. FY2025 revenue was $0.9B.", "UV"],
  ["In CAD:\nFY2025 revenue was $912M.\nMercury Systems:\nFY2025 net loss was $37.9M.", "UU"],
  ["First half:\nFY2025 revenue was $912M.\nMRCY:\nFY2025 net loss was $37.9M.", "UU"],
  ["USD:\nFY2025 revenue was $912M.\nFY2024:\nRevenue was $835.3M.", "VV"],
  ["FY2025 revenue was $912M. USD.", "V"],
  ["FY2025 revenue was $912M. FY2024.", "U"],
  ["FY2025 revenue was $912M. FY2025.", "V"],
  ["FY2025 revenue was $912M. MRCY.", "V"],
  ["FY2025 revenue was $912M. Q4.", "U"],
  ["FY2025 revenue was $912M. CAD.\nFY2025 gross margin was 27.9%.", "UU"],
]);
