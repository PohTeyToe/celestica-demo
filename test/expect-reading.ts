import { expect } from "vitest";
import type { DraftFigure } from "../src/draft-check.ts";

// Older tests used No cell for both an unknown core and an unverified
// qualifier. A comparison can survive, but a match must never go green.
// Round 22's fixture ledger checks the specific comparison in either case.
export function unchecked(row: DraftFigure, text: string) {
  if (row.status === "no_cell") {
    expect(row.cell,text).toBeUndefined();
    return;
  }
  if (row.status==="same") expect(row.description,text).toContain("Number matches the filing");
  for (const quote of row.unread ?? []) {
    expect(text).toContain(quote);
  }
}

export function historical(rows: DraftFigure[], codes: string, text: string) {
  expect(rows,text).toHaveLength(codes.length);
  for (const [i,row] of rows.entries()) {
    const code = codes[i].toUpperCase();
    if (code === "N") unchecked(row,text);
    else {
      expect("SATMDWF").toContain(code);
      expect(row.status,text).toBe(["S","A","T","M"].includes(code) ? "same" : "different");
      if (code === "M") unchecked(row,text);
    }
  }
}
