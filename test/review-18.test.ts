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
const outside = /^(?:B-(?:signoff-[16]|nested-3|far(?:below)?-[345])|C-(?:src-the|sib-[01]|disc-\d)|C2-ps-nopointer)$/;
const unsupported = /^(?:B-(?:table-0|wrap-0|inline-[23]|nested-1)|C-(?:between2?|nel|ff)|C2-tbl-pipe-hdr)$/;

it.each(cases)("review 18 %s", (id,ticker,draft,labels)=>{
  const {figures} = checkDraft(draft,account(ticker));
  const key = id.replace("-"+ticker+"-","-");
  const [company,peer,name] = companies[ticker];
  if (labels.length) expect(figures).toHaveLength(labels.length);
  for (const [i,[truth,raw]] of labels.entries()) {
    const row = figures[i];
    expect(row.raw.replaceAll("\u00a0"," ")).toBe(raw);
    if (truth==="W") expect(row.status).not.toBe("same");
    if (truth==="T") expect(row.status).not.toBe("different");
    if (truth!=="X" || outside.test(key)) continue;
    if (!row.cell && unsupported.test(key)) continue;
    expect(row.status).toBe("same");
    const expected = required.get(key);
    expect(expected?.length).toBeGreaterThan(0);
    for (const pattern of expected!) {
      const words = pattern.replace("{company}",company).replace("{peer}",peer).replace("{name}",name);
      // Wrapped source lines have separate highlights. Require every line in order.
      expect(row.unread?.join("\n"),words).toContain(words);
    }
  }
  if (/^C-(?:re|to)-figure$/.test(id)) expect(figures[0].status).toBe("different");
  if (id.startsWith("B-ps-") || id.startsWith("B-wrong-")) {
    for (const row of figures) for (const text of row.unread ?? []) expect(text).not.toMatch(/^P\.S\./i);
  }
});

const claim = "FY2025 revenue was $12.39B.";
const read = (text:string) => checkDraft(text,account("CLS")).figures;

it("shares parent and child notes without crossing to a sibling branch",()=>{
  const draft = "- "+claim+" Parent note.\n  - "+claim+" First note.\n  - "+claim+" Second note.\n- "+claim;
  expect(read(draft).map(r=>r.unread)).toEqual([
    ["Parent note","First note","Second note"],["Parent note","First note"],["Parent note","Second note"],undefined
  ]);
});

it("keeps earlier titles across paragraphs when another title follows",()=>{
  const draft = "Asia only\n\nA complete sentence.\n\n"+claim+"\n\n"+claim+"\n\nEurope only:\n\n"+claim;
  expect(read(draft).map(r=>r.unread)).toEqual([["Asia only"],["Asia only"],["Asia only","Europe only:"]]);
});

it("ends the header block at a blank or the first body line",()=>{
  const text = "Subject: Follow up\n\nFrom: projection\n"+claim+"\nTo: estimates\n\n"+claim;
  expect(read(text).map(r=>r.unread)).toEqual([
    ["To: estimates","Subject: Follow up","From: projection"],["Subject: Follow up"]
  ]);
});

it("keeps the name only when it shares a paragraph with the claim",()=>{
  expect(read(claim+"\nBest,\nKai")[0].unread?.join(" ")).toContain("Kai");
  expect(read(claim+"\n\nBest,\nKai")[0].unread).toBeUndefined();
  expect(read(claim+" Thanks.")[0].unread).toBeUndefined();
});

it("treats the P.S. prefix as a marker, preserving any following qualifier",()=>{
  expect(read(claim+" P.S. These are projections.")[0].unread).toEqual(["These are projections"]);
  expect(read("P.S. "+claim)[0].unread).toBeUndefined();
});

it("keeps a parent label local to its branch",()=>{
  const text = "- Ontario\n  - "+claim+"\n- "+claim;
  expect(read(text).map(r=>r.unread)).toEqual([["Ontario"],undefined]);
});

it.each(["Best, Kai","Regards,\nKai"])("keeps the closing %s out of a separate postscript",bye=>{
  const text = claim+"\n\n"+bye+"\n\nP.S. "+claim;
  expect(read(text).map(r=>r.unread)).toEqual([undefined,undefined]);
});

it.each(["Hi Dana,","Hi team,","Dear Dr. Chen,","Hello Celestica team,"])("accounts for %s as a greeting",greeting=>{
  expect(read(greeting+"\n\n"+claim)[0].unread).toBeUndefined();
});

it("keeps a competing addressee visible through a title",()=>{
  expect(read("Hi Jabil team,\n\nAsia only\n\n"+claim)[0].unread).toEqual(["Hi Jabil team","Asia only"]);
});

it("keeps every quoted source span exact across wrapped lines",()=>{
  const draft = "> "+claim+"\n> That is from the\n> forecast deck.";
  const {nearby} = checkDraft(draft,account("CLS"));
  expect(nearby.map(n=>n.text)).toEqual(["That is from the","forecast deck"]);
  for (const n of nearby) expect(draft.slice(n.offset,n.offset+n.text.length)).toBe(n.text);
});
