import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import { GET as company } from "../api/company.ts";
import { POST as mcp } from "../api/mcp.ts";
import * as sec from "../api/_sec.ts";
import { findMentions, type LiveCompany } from "../src/edgar.ts";

const snapshot = (ticker: string) =>
  JSON.parse(readFileSync(new URL(`../public/snapshot/${ticker}.json`,import.meta.url),"utf8"));

it("keeps a corporate suffix together in the saved and live Enphase excerpts", () => {
  const sentence = snapshot("ENPH").mentions.mentions[0].sentences
    .find((s: {text: string}) => s.text.includes("Sunwoda Electric Co.")).text;
  expect(sentence).toContain("Co. Ltd. to assemble and test");
  const scan = findMentions(sentence + " Prices are negotiated quarterly.", "Enphase Energy");
  expect(scan[0].sentences[0].text).toBe(sentence);
});

async function call(name: string, args: Record<string,string>) {
  const res = await mcp(new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {name, arguments: args} }),
  }));
  const raw = await res.text();
  const result = JSON.parse(raw.startsWith("{") ? raw : raw.split("\n").find(l => l.startsWith("data: "))!.slice(6)).result;
  expect(result.isError).toBeFalsy();
  return JSON.parse(result.content[0].text);
}

it("uses the same Mercury mapping on CIK and ticker requests, and compares zero as different via MCP", async () => {
  const c: LiveCompany = snapshot("MRCY").company;
  const revenues = c.facts.filter(f => f.metric === "revenue");
  const usd = revenues.map(f => ({
    accn: f.accession, start: String(f.fiscalYear-1)+"-07-01", end: f.periodEnd,
    val: f.value, form: "10-K", fy: f.fiscalYear, fp: "FY", filed: c.filings.find(a => a.accession === f.accession)!.filed,
  }));
  const recent = {
    accessionNumber: usd.map(r => r.accn), reportDate: usd.map(r => r.end), form: usd.map(r => r.form),
    filingDate: usd.map(r => r.filed), primaryDocument: c.filings.map(f => f.documentUrl.split("/").at(-1)),
  };
  const mock = vi.spyOn(sec, "secFetch").mockImplementation(async url => {
    if (url.endsWith("company_tickers.json")) return [{ ticker: "MRCY", cik_str: c.cik }];
    if (url.includes("submissions")) return { cik:c.cik, name:c.legalName, sic:c.sic, filings:{recent} };
    if (url.includes("companyfacts")) return { cik:c.cik, facts:{"us-gaap":{Revenues:{units:{USD:usd}}}} };
    if (url.endsWith(".htm")) return '<xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:OpticalDevicesMember</xbrldi:explicitMember>';
    throw new Error("Unexpected SEC URL");
  });
  try {
    const page = await (await company(new Request("http://localhost/api/company?cik="+c.cik))).json();
    const live = await call("get_account_brief", {ticker:"MRCY"});
    expect(mock.mock.calls.some(([url]) => url.endsWith(".htm"))).toBe(false);
    const subset = await call("check_draft", {ticker:"MRCY",text:"Optical Devices:\n- FY2025 revenue was $912.0M."});
    expect(subset.numbers[0]).toMatchObject({status:"same",unread:[]});
    expect(subset.unread).toEqual(["Optical Devices:"]);
    expect(page.segment.label).toBe("ATS: Aerospace and Defense");
    expect(page.segmentNote).toBe("our pick");
    expect(live.celesticaSegment).toBe(page.segment.label+" · "+page.segmentNote);
    const result = await call("check_draft", {ticker:"MRCY",text:"FY2025 revenue was $0B. FY2025 revenue was $0.9B."});
    expect(result.summary).toEqual({figures:2,same:1,different:1,no_cell:0,unread:0});
    expect(result.numbers.map((n: {status:string})=>n.status)).toEqual(["different","same"]);
    const draft = "FY2025 revenue was $912.0M\r\nEUR.";
    const mixed = "FY2025 revenue was $912.0M.\n\nResMed:\nFY2025 revenue was $912.0M.";
    const wrapped = await call("check_draft", { ticker: "MRCY", text: draft });
    expect(wrapped.summary).toEqual({ figures: 1, same: 1, different: 0, no_cell: 0, unread: 1 });
    const scoped = await call("check_draft", { ticker: "MRCY", text: mixed });
    expect(scoped.numbers.map((n: {status: string}) => n.status)).toEqual(["same", "same"]);
    for (const text of [draft,mixed,"Subject: Meeting\nIn Lisbon, FY2025 revenue was $900M. These are estimates.","FY2025 revenue was $912.0M.","In Lisbon, FY2025 revenue was $900M. These are estimates.","2025 revenue was $1B."]) {
      const result = await call("check_draft",{ticker:"MRCY",text});
      const editor = checkDraft(text,page);
      expect(Object.keys(result).sort()).toEqual(["company","numbers","summary","ticker","unread"]);
      expect(result.summary).toEqual(editor.summary);
      expect(result.unread).toEqual(editor.unread.map(n=>n.text));
      expect(result.numbers).toEqual(editor.figures.map(({raw:written,status,cell,description,unread=[]})=>
        ({written,status,cell,description,unread})));
      expect(JSON.stringify(result)).not.toContain("listed above");
    }
    expect(scoped.unread).toEqual(["ResMed:"]);
    expect(scoped.numbers.every((r:{unread:string[]})=>!r.unread.length)).toBe(true);
    expect(scoped.numbers[0].cell).toMatchObject({ value: 912020000, periodEnd: "2025-06-27", currency: "USD", period: "annual", basis: "as filed" });
  } finally {
    mock.mockRestore();
  }
});

it.each(["Subject: Hello,", "To: Dana,", "Subject: Results,\nTo: Dana,\nFrom: Jay,"])(
  "returns no MCP rows while composing headers in %s", async text=>{
    const result = await call("check_draft", {ticker:"CLS",text});
    expect(result.numbers).toEqual([]);
    expect(result.summary).toMatchObject({same:0,different:0,no_cell:0});
  },
);
