import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account } from "./draft-fixtures.ts";
import review from "./fixtures/review-19.json" with {type:"json"};
import qualifiers from "./qualifiers-19.json" with {type:"json"};
import appendixC from "./qualifiers-18.json" with {type:"json"};

// C replays the same 72 drafts. Keep the original oracle for those rows.
// The review labels controls X too. A banner before an address is in scope.
const required = new Map(Object.entries({...qualifiers,...appendixC}));
const unsupported = /^(?:Q-gt-in-text|Gr-sanmina-your|P-ps-colon|C-(?:between2?|nel|ff)|C2-tbl-pipe-hdr)$/;
const cases = review.drafts as [string,string,string,[string,string][]][];
it.each(cases)("review 19 %s", (id,ticker,text,labels)=>{
  const {figures,unread,summary} = checkDraft(text,account(ticker));
  for (const [i,[truth,raw]] of labels.entries()) {
    const row = figures[i];
    expect(row.raw.replaceAll("\u00a0"," ")).toBe(raw);
    if (truth==="T") expect(row.status).not.toBe("different");
    if (truth==="W") expect(row.status).not.toBe("same");
    if (/^(?:ST-|I-|P-(?:ind|st)-)/.test(id)) expect(row.status).toBe("same");
    if (truth!=="X") continue;
    expect(summary.unread,text).toBeGreaterThan(0);
    const phrases = required.get(id);
    if (!phrases) continue; // The former out-of-scope controls have no substring oracle.
    if (row.cell || !unsupported.test(id)) expect(row.status).toBe("same");
    expect(phrases.length).toBeGreaterThan(0);
    for (const phrase of phrases!) expect([...unread.map(n=>n.text),...row.unread ?? []].join("\n")).toContain(phrase);
  }
});
