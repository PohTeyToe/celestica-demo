import { afterAll, expect } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

// Exercise each successful claim in the live checker suites, including mixed
// verdicts, the saved excerpt and the sentences in generated drafts.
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

const seen = new Set<string>();
let generated = 0, failed = 0;
const samples: string[] = [];

export function probe(text: string, company: Company) {
  const key = company.ticker + "\n" + text;
  if (seen.has(key)) return;
  seen.add(key);
  const { figures } = checkDraft(text, company);
  // With multiple independent sentences only the adjacent sentence is
  // necessarily qualified. Also probe each sentence in isolation below.
  const head = figures[0]?.context ?? text;
  const tail = figures.at(-1)?.context ?? text;
  const first = figures.filter(f => f.end <= text.indexOf(head) + head.length).length;
  const last = figures.filter(f => f.start >= text.lastIndexOf(tail)).length;
  for (const pair of variants(text)) {
    for (const [side, variant] of pair.entries()) {
      generated++;
      const result = checkDraft(variant, company).figures;
      const affected = side === 0 ? result.slice(0, first) : result.slice(-last);
      if (!result.length || result.length !== figures.length || affected.some(f => f.status === "verified")) {
        failed++;
        if (samples.length < 5) samples.push(variant);
      }
    }
  }
}

export function checkWithScope(text: string, company: Company) {
  const report = checkDraft(text, company);
  if (report.summary.verified) probe(text, company);
  for (const f of report.figures) if (f.status === "verified") probe(f.context, company);
  return report;
}

afterAll(() => {
  const message = failed + " failures in " + generated + " mutations of " + seen.size + " claims";
  if (process.env.SCOPE_COUNTS) console.info(message);
  expect(failed, message + "\n" + JSON.stringify(samples)).toBe(0);
}, 30000);
