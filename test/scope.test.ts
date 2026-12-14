import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";
import { EXAMPLES } from "../src/examples.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const companies = new Map(EXAMPLES.map(({ticker}) => [ticker, JSON.parse(read("../public/snapshot/" + ticker + ".json")).company as Company]));
const mercury = companies.get("MRCY")!;

// Frozen inputs from the three suites at 4e6e271, including their generated
// emails, so a change in which drafts compare can never shrink this proof.
const conflicts = [
  "CAD", "EUR", "in Japanese yen", "in CAD", "for 3 months", "per quarter", "Q4 FY2025", "H1 FY2025",
  "in calendar year 2025", "CY2025", "Apple", "AAPL", "for Microsoft", "MSFT",
  "will be", "would be", "if approved", "not", "excluding services", "not USD",
];
const joins = [" ", ", ", "\n", "\r\n", "\n\n", ". ", "()", " — ", ":\n", "\u2028", "\u00a0"];
function* variants(text: string): Generator<[string, string]> {
  const body = text.replace(/[.!?]$/, "");
  for (const q of conflicts) {
    for (const join of joins) {
      if (join === "()") yield ["(" + q + ") " + text, body + " (" + q + ")."];
      else if (join === ":\n") yield [q + join + text, text + "\n" + q + ":"];
      else yield [q + join + text, body + join + q + "."];
    }
  }
}

const seeds: [string, string][] = read("./fixtures/draft-seeds.jsonl").trim().split("\n").map(line => JSON.parse(line));
it("covers all 191,400 earlier mutations, now checking every figure", () => {
  let count = 0;
  for (const [ticker, text] of seeds) {
    // Seeds contain dollar and percent tokens, or one amount with a scale word.
    const expected = Math.max(1, text.match(/[$%]/g)?.length ?? 0);
    for (const pair of variants(text)) for (const variant of pair) {
      const report = checkDraft(variant, companies.get(ticker)!);
      if (!report.warning || report.figures.length !== expected || report.figures.some(f => f.status !== "unsupported")) {
        throw new Error(JSON.stringify({ variant, expected, summary: report.summary, warning: report.warning }));
      }
      count++;
    }
  }
  expect(count).toBe(191400);
}, 90000);

// These are expected inputs and counts, independent of both the parser and its
// vocabulary. Include a wrong number, so suppressing only green also fails.
const claims = ["FY2025 revenue was $912.0M.", "FY2025 net loss was $37.9M.", "FY2025 revenue was $835.3M."];
const block = claims.join("\n");
const words = [
  ...conflicts, "GBP", "C$", "€", "£", "Canadian dollars", "euros", "RMB", "JPY", "INR", "CHF", "AUD",
  "quarter", "quarterly", "first-half", "half-year", "half", "H2", "Q1", "Q4", "TTM", "LTM",
  "trailing twelve months", "trailing-twelve-month", "trailing 12 months", "calendar year", "forecast",
  "forecasts", "guidance", "target", "targets", "projected", "expects", "adjusted", "non-GAAP", "non GAAP",
  "pro forma", "pro-forma", "organic", "per share", "per employee", "in thousands", "in millions",
  "ResMed", "RMD", "Arista Networks", "ANET", "Celestica", "CLS", "Luminar", "LAZR", "Tesla", "TSLA",
  "Acme Corp.", "Nvidia", "NVDA", "Amazon", "AMZN", "actually", "both", "these figures", "all figures above",
  "this revenue", "all prior figures", "correction", "excluding", "instead", "never", "up to", "at most", "at least",
  "over", "under", "above", "below", "more than", "less than", "about", "nearly", "roughly", "approximately",
  "3Q25", "1H2025", "H1FY25", "Q3FY2025", "semi-annual", "EPS", "per capita", "Mexican pesos",
  "Fabrinet", "Sanmina", "Inventec", "Wistron", "Ford", "Oracle", "Cisco", "Dell", "Walmart", "Adobe",
  "Broadcom", "AVGO", "Jabil", "Hon Hai", "without", "nor", "approx.", "up  to", "non‑GAAP", "per\nshare",
  "Both figures are in CAD.", "They are pro forma figures.", "These are non-GAAP numbers.", "All dollar figures are in thousands.",
  "Actually, the revenue figure is for Q4.", "All figures above are forecasts.", "Both are adjusted.", "Both are per employee.",
];
it.each(words)("puts every comparison in review wherever the draft says %s", word => {
  const positions: [string, number][] = [
    [claims[0].slice(0, -1) + " " + word + ".\n" + claims.slice(1).join("\n"), 3],
    [claims[0] + "\n" + word + "\n" + claims.slice(1).join("\n"), 3],
    [block + " " + word + ".", 3],
    ["## " + word + "\n" + block, 3],
    [block + "\n- " + word, 3],
    [block + "\n| Notes | " + word + " |", 3],
    [(block + "\n").repeat(15) + word, 45],
    [block.padEnd(17999 - word.length, " ") + "\n" + word, 3],
  ];
  for (const [text, expected] of positions) {
    const report = checkDraft(text, mercury);
    expect(report.warning, text.slice(-90)).toBeTruthy();
    expect(report.summary).toEqual({figures: expected, verified: 0, wrong: 0, unsupported: expected});
    expect(report.figures.every(f => f.cell && f.status === "unsupported")).toBe(true);
    expect(report.figures.slice(0,3).map(f => f.comparison)).toEqual(["equal","equal","different"]);
  }
});

it.each(["up to", "at most"])("compares the numeral and leaves the %s bound to the reader", bound => {
  for (const [amount, comparison] of [["$912.0M","equal"], ["$912.1M","different"], ["USD 913,000,000","different"]]) {
    const text = "FY2025 revenue was " + bound + " " + amount + ".";
    const result = checkDraft(text, mercury);
    expect(result.warning).toContain(bound);
    expect(result.figures).toMatchObject([{status:"unsupported", comparison, cell:{value:912020000, label:"Revenue"}}]);
  }
});

it.each(["This revenue of $912.0M is quarterly.", "This revenue of $912.0M is for Apple.",
  "Revenue of $912.0M is not in USD.", "FY2025 revenue of $912.0M is a forecast."])("quotes a correction even with its own amount: %s", correction => {
  const report = checkDraft(claims[0]+" "+correction,mercury);
  expect(report.warning).toContain(correction);
  expect(report.summary).toEqual({figures:2,verified:0,wrong:0,unsupported:2});
  expect(report.figures.every(f => f.cell?.value === 912020000)).toBe(true);
});

it("keeps ordinary annual comparisons in all three positions", () => {
  expect(checkDraft(block,mercury).figures.map(f=>f.status)).toEqual(["verified","verified","wrong"]);
});
