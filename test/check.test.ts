import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkBrief, extractNumbers, matchesAtPrecision, parseCitation } from "../src/check.ts";
import { findCompany, loadDataset, type Company } from "../src/data.ts";

// A small made-up company so each rule can be checked by hand.
const ACME: Company = {
  ticker: "ACME",
  name: "Acme Test Co",
  legalName: "ACME TEST CO",
  cik: 1,
  market: "HealthTech",
  fiscalYearEnd: "1231",
  sources: { companyfacts: "", submissions: "" },
  filings: [],
  facts: [
    { metric: "revenue", tag: "us-gaap:Revenues", fiscalYear: 2024, periodEnd: "2024-12-31", value: 1_000_000_000, unit: "USD", accession: "0000000001-25-000001" },
    { metric: "revenue", tag: "us-gaap:Revenues", fiscalYear: 2025, periodEnd: "2025-12-31", value: 1_234_567_000, unit: "USD", accession: "0000000001-26-000001" },
    { metric: "net_income", tag: "us-gaap:NetIncomeLoss", fiscalYear: 2025, periodEnd: "2025-12-31", value: -29_700_000, unit: "USD", accession: "0000000001-26-000001" },
    { metric: "rd_expense", tag: "us-gaap:ResearchAndDevelopmentExpense", fiscalYear: 2025, periodEnd: "2025-12-31", value: 123_456_700, unit: "USD", accession: "0000000001-26-000001" },
  ],
  excerpts: [{ section: "business", accession: "0000000001-26-000001", fiscalYear: 2025, url: "", text: "We have shipped 86.4 million units in over 160 countries." }],
};

describe("matchesAtPrecision", () => {
  it("accepts the value rounded to the digits shown", () => {
    expect(matchesAtPrecision(1.23e9, 1_234_567_000, -7, false)).toBe(true);
    expect(matchesAtPrecision(983.6e6, 983_575_000, -5, false)).toBe(true); // float-safe
  });
  it("accepts the value truncated to the digits shown", () => {
    expect(matchesAtPrecision(102e6, 102_658_000, -6, false)).toBe(true);
  });
  it("rejects anything further off", () => {
    expect(matchesAtPrecision(836e6, 835_300_000, -6, false)).toBe(false);
    expect(matchesAtPrecision(1.24e9, 1_234_567_000, -7, false)).toBe(false);
  });
  it("needs a written sign to match, but compares unsigned figures by size", () => {
    expect(matchesAtPrecision(-42, -41.9, 0, true)).toBe(true);
    expect(matchesAtPrecision(42, -41.9, 0, true)).toBe(false);
    expect(matchesAtPrecision(29.7e6, -29.7e6, -5, false)).toBe(true);
  });
});

describe("extractNumbers", () => {
  const raw = (s: string) => extractNumbers(s).map((n) => n.raw);

  it("reads money with scale words and suffixes", () => {
    const [a, b, c] = extractNumbers("Revenue $1.33B, then $1,472,985,000 and $57 million");
    expect([a.kind, a.value, a.decimals]).toEqual(["money", 1.33e9, -7]);
    expect([b.value, b.decimals]).toEqual([1_472_985_000, 0]);
    expect(c.value).toBe(57e6);
  });
  it("reads percents with signs, including the unicode minus", () => {
    const [a, b] = extractNumbers("growth of −41.9% and +10.7%");
    expect([a.kind, a.value, a.explicitSign]).toEqual(["percent", -41.9, true]);
    expect(b.value).toBe(10.7);
  });
  it("reads accounting parentheses as negative", () => {
    const [n] = extractNumbers("Operating loss, FY2025: $(19.6)M");
    expect([n.value, n.explicitSign]).toEqual([-19.6e6, true]);
  });
  it.each([
    ["about 10% over FY2022 (about $7.25B).","$7.25B",7.25e9],
    ["R&D (about $40.7M),","$40.7M",40.7e6],
    ["(gross profit -$78.2M).","-$78.2M",-78.2e6],
    ["(gross profit -$25.7M).","-$25.7M",-25.7e6],
    ["an aside (28.5%)!","28.5%",28.5],
    ["revenue [$912M],","$912M",912e6],
    ["the loss was ($37.9M).","($37.9M)",-37.9e6],
    ["(a loss of $(19.6)M).","$(19.6)M",-19.6e6],
  ] as const)("keeps just the figure and its accounting sign in %s",(text,label,value)=>{
    const n = extractNumbers(text,10).at(-1)!;
    expect(n).toMatchObject({raw:label,value});
    expect(text.slice(n.start-10,n.end-10)).toBe(label);
  });
  it("skips years, dates, form names, list markers and standard numbers", () => {
    expect(raw("FY2025 and fiscal 2024, filed 2026-02-17, As of December 31, 2025, the 10-K Item 1 under ISO 13485")).toEqual([]);
    expect(raw("1. First point")).toEqual([]);
  });
  it("keeps plain counts", () => {
    expect(raw("over 160 countries")).toEqual(["160"]);
  });
  it("flags comparisons such as 'under 30%'", () => {
    expect(extractNumbers("Gross margin is under 30%")[0].comparator).toBe("under");
  });
});

describe("parseCitation", () => {
  it("resolves fiscal year + tag + accession to one fact", () => {
    const c = parseCitation("[FY2025, us-gaap:Revenues, 0000000001-26-000001]", ACME);
    expect(c.status).toBe("resolved");
    expect(c.facts[0].value).toBe(1_234_567_000);
  });
  it("accepts a plain metric name in place of the tag", () => {
    expect(parseCitation("FY2025 R&D, 0000000001-26-000001", ACME).status).toBe("resolved");
  });
  it("marks a citation that names the filing but not the figure as partial", () => {
    expect(parseCitation("[FY2025, …0000000001-26-000001]", ACME).status).toBe("partial");
  });
  it("marks unknown filings and year mismatches as broken", () => {
    expect(parseCitation("[FY2025, us-gaap:Revenues, 0000000009-26-000001]", ACME).status).toBe("broken");
    expect(parseCitation("[FY2024, us-gaap:Revenues, 0000000001-26-000001]", ACME).status).toBe("broken");
  });
  it("resolves a 10-K Item 1 citation to the saved excerpt", () => {
    expect(parseCitation("[10-K 0000000001-26-000001, Item 1]", ACME)).toMatchObject({ status: "resolved", excerpt: true });
  });
});

describe("checkBrief", () => {
  it("verifies matching figures and says which fact backs each", () => {
    const r = checkBrief("- FY2025 revenue: $1.23B [FY2025, us-gaap:Revenues, 0000000001-26-000001]", ACME);
    expect(r.summary).toMatchObject({ figures: 1, verified: 1, cited: 1, citationBacked: 1, citationsResolved: 1 });
    expect(r.figures[0].matched).toBe("FY2025 Revenue $1,234.6M");
  });
  it("marks a figure wrong when the year and metric are named and the value is off", () => {
    const r = checkBrief("- FY2025 revenue: about $1.5B", ACME);
    expect(r.figures[0]).toMatchObject({ status: "wrong", expected: "FY2025 Revenue $1,234.6M" });
    expect(r.figures[0].offByPercent).toBeCloseTo(21.5, 1);
  });
  it("marks a figure unsupported when no saved value or filing text backs it", () => {
    const r = checkBrief("The company has 4,200 employees.", ACME);
    expect(r.figures[0].status).toBe("unsupported");
  });
  it("checks computed ratios against the filing values", () => {
    const r = checkBrief("- FY2025 revenue growth: 23.5%\n- FY2025 R&D as a share of revenue: 10.0%", ACME);
    expect(r.figures.map((f) => f.status)).toEqual(["verified", "verified"]);
  });
  it("matches numbers quoted from the 10-K text", () => {
    const r = checkBrief("It has shipped 86.4 million units in over 160 countries. [10-K 0000000001-26-000001, Item 1]", ACME);
    expect(r.figures.map((f) => [f.status, f.citationBacked])).toEqual([["verified", true], ["verified", true]]);
  });
  it("treats a net loss written without a sign as the same size", () => {
    expect(checkBrief("- FY2025 net loss: $29.7M", ACME).figures[0].status).toBe("verified");
  });
  it("does not count a citation as backing a figure it does not point at", () => {
    const r = checkBrief("- FY2025 revenue: $1.23B [FY2025, us-gaap:NetIncomeLoss, 0000000001-26-000001]", ACME);
    expect(r.figures[0]).toMatchObject({ status: "verified", citationBacked: false });
  });
  it("checks 'under X' claims against the latest year", () => {
    expect(checkBrief("R&D share of revenue is under 15%.", ACME).figures[0].status).toBe("verified");
    expect(checkBrief("R&D share of revenue is under 5%.", ACME).figures[0].status).toBe("wrong");
  });
});

describe("published results", () => {
  it("preserves the December cell, excerpt and citation breakdown", () => {
    const reports = loadDataset().companies.map(c =>
      checkBrief(readFileSync(new URL(`../runs/${c.ticker}/v2.md`, import.meta.url), "utf8"), c));
    const matches = reports.flatMap(r => r.figures).filter(f => f.status === "verified");
    const citations = reports.flatMap(r => r.citations).filter(c => c.status === "resolved");
    expect(matches).toHaveLength(61);
    expect(matches.filter(f => f.matched?.startsWith("10-K"))).toHaveLength(2);
    expect(citations.filter(c => c.excerpt)).toHaveLength(5);
    expect(citations.filter(c => c.facts.length === 1)).toHaveLength(77);
  });

  it("match a fresh run of the checker over the saved briefs", () => {
    const ds = loadDataset();
    const saved = JSON.parse(readFileSync(new URL("../runs/eval.json", import.meta.url), "utf8"));
    for (const r of saved.results) {
      for (const v of ["v1", "v2"]) {
        const brief = readFileSync(new URL(`../runs/${r.ticker}/${v}.md`, import.meta.url), "utf8");
        expect(checkBrief(brief, findCompany(ds, r.ticker)!).summary).toEqual(r.versions[v].summary);
      }
    }
  });
});
