import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { account } from "./draft-fixtures.ts";
import review from "./fixtures/review-18.json" with {type:"json"};
import qualifiers from "./qualifiers-18.json" with {type:"json"};

// B repeats the same drafts for three companies. Use the reviewer's
// original wording as the oracle, independent of what the editor quotes.
const companies = {CLS:["Celestica","Jabil","Mandeep"], ANET:["Arista","Cisco","Jayshree"], RMD:["ResMed","Philips","Brett"]};
const required = new Map(Object.entries(qualifiers));
const cases = review.drafts as [string,keyof typeof companies,string,[string,string][]][];
const unsupported = /^(?:B-(?:table-0|wrap-0|inline-[23]|nested-1)|C-(?:between2?|nel|ff)|C2-tbl-pipe-hdr)$/;

it.each(cases)("review 18 %s", (id,ticker,draft,labels)=>{
  const {figures,unread,summary} = checkDraft(draft,account(ticker));
  const key = id.replace("-"+ticker+"-","-");
  const [company,peer,name] = companies[ticker];
  if (labels.length) expect(figures).toHaveLength(labels.length);
  for (const [i,[truth,raw]] of labels.entries()) {
    const row = figures[i];
    expect(row.raw.replaceAll("\u00a0"," ")).toBe(raw);
    if (truth==="W") expect(row.status).not.toBe("same");
    if (truth==="T") expect(row.status).not.toBe("different");
    if (truth!=="X") continue;
    expect(summary.unread,draft).toBeGreaterThan(0);
    const expected = required.get(key);
    if (!expected) continue; // No specific substring was supplied for the old controls.
    if (row.cell || !unsupported.test(key)) expect(row.status).toBe("same");
    expect(expected.length).toBeGreaterThan(0);
    for (const pattern of expected!) {
      const words = pattern.replace("{company}",company).replace("{peer}",peer).replace("{name}",name);
      // Wrapped source lines have separate highlights. Require every line in order.
      expect([...unread.map(n=>n.text),...row.unread ?? []].join("\n"),words).toContain(words);
    }
  }
  if (/^C-(?:re|to)-figure$/.test(id)) expect(figures[0].status).toBe("different");
});
