// The live brief: EDGAR JSON (saved fixtures, trimmed to 10-K facts) -> cells -> brief -> checks.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POST as mcpRoute } from "../api/mcp.ts";
import { GET as mentionsRoute } from "../api/mentions.ts";
import { buildBrief, draftEmail, fmtMoney, headline, verifyFigure, wordCount, type FigureSpec } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
import { annualFacts, findMentions, htmlToText, reduceCompany, roleOf, shortName, type XbrlFact } from "../src/edgar.ts";

const load = (t: string) => {
  const f = JSON.parse(readFileSync(new URL(`./fixtures/${t}.json`, import.meta.url), "utf8"));
  return reduceCompany(f.companyfacts, f.submissions, "2026-12-13T00:00:00Z");
};
const CLS = load("CLS");
const ANET = load("ANET");

describe("reduceCompany", () => {
  it("keeps one value per fiscal year from that year's own 10-K", () => {
    const rev = CLS.facts.filter((f) => f.metric === "revenue");
    expect(rev.map((f) => [f.fiscalYear, f.value, f.accession])).toEqual([
      [2024, 9_646_000_000, "0001030894-25-000014"],
      [2025, 12_390_900_000, "0001030894-26-000011"],
    ]);
  });
  it("lines every metric up on revenue's years and names the source tag", () => {
    const years = new Set(ANET.facts.filter((f) => f.metric === "revenue").map((f) => f.fiscalYear));
    expect(ANET.facts.every((f) => years.has(f.fiscalYear))).toBe(true);
    expect(ANET.facts.find((f) => f.metric === "inventory")?.tag).toBe("us-gaap:InventoryNet");
    expect(years.size).toBe(6);
  });
  it("labels the company and its latest 10-K", () => {
    expect([CLS.name, CLS.sic, CLS.latest10K?.accession]).toEqual(["Celestica", "3672", "0001030894-26-000011"]);
    expect(shortName("ARISTA NETWORKS, INC.")).toBe("Arista Networks");
    expect(shortName("JPMORGAN CHASE & CO")).toBe("Jpmorgan Chase");
  });
  it("skips quarter-length periods and a re-filed duplicate of the same year", () => {
    const f = (start: string, end: string, accn: string, filed: string): XbrlFact => ({ start, end, val: 1, accn, fy: 2025, fp: "FY", form: "10-K", filed });
    const picked = annualFacts([f("2025-10-01", "2025-12-31", "a", "2026-02-01"), f("2025-01-01", "2025-12-31", "b", "2026-02-01"), f("2025-01-01", "2025-12-31", "c", "2026-05-01")]);
    expect(picked.map((x) => x.accn)).toEqual(["b"]);
  });
});

describe("reduceCompany against tricky upstream data", () => {
  const fact = (val: number, start: string, end: string, accn: string, fy: number): XbrlFact => ({ start, end, val, accn, fy, fp: "FY", form: "10-K", filed: `${fy + 1}-02-15` });
  const subs = { cik: "9", name: "TEST CO", filings: { recent: { accessionNumber: ["k25", "k24"], form: ["10-K", "10-K"], reportDate: ["2025-12-31", "2024-12-31"], filingDate: ["2026-02-15", "2025-02-15"], primaryDocument: ["a.htm", "b.htm"] } } };
  const usd = (...xs: XbrlFact[]) => ({ units: { USD: xs } });

  it("never takes a prior-year comparative as the filing's own year", () => {
    // The FY2025 10-K carries only the FY2024 comparative for gross profit; FY2025 gross profit is missing.
    const cf = { cik: 9, entityName: "TEST CO", facts: { "us-gaap": {
      Revenues: usd(fact(100e6, "2024-01-01", "2024-12-31", "k24", 2024), fact(120e6, "2025-01-01", "2025-12-31", "k25", 2025)),
      GrossProfit: usd(fact(40e6, "2024-01-01", "2024-12-31", "k25", 2025)),
    } } };
    const c = reduceCompany(cf, subs);
    expect(c.facts.filter((f) => f.metric === "gross_profit")).toEqual([]);
    expect(c.facts.filter((f) => f.metric === "revenue").map((f) => [f.fiscalYear, f.value])).toEqual([[2024, 100e6], [2025, 120e6]]);
  });
  it("prefers total revenue over a goods-only tag with a longer history", () => {
    const cf = { cik: 9, entityName: "TEST CO", facts: { "us-gaap": {
      Revenues: usd(fact(100e6, "2024-01-01", "2024-12-31", "k24", 2024), fact(120e6, "2025-01-01", "2025-12-31", "k25", 2025)),
      SalesRevenueGoodsNet: usd(fact(20e6, "2023-01-01", "2023-12-31", "k23", 2023), fact(30e6, "2024-01-01", "2024-12-31", "k24", 2024), fact(40e6, "2025-01-01", "2025-12-31", "k25", 2025)),
    } } };
    expect(reduceCompany(cf, subs).facts.find((f) => f.metric === "revenue" && f.fiscalYear === 2025)?.value).toBe(120e6);
  });
  it("drops a 10-K missing from the index when its latest period is only a comparative", () => {
    const cf = { cik: 9, entityName: "TEST CO", facts: { "us-gaap": {
      Revenues: usd(fact(100e6, "2024-01-01", "2024-12-31", "k24", 2024)),
      GrossProfit: usd(fact(40e6, "2024-01-01", "2024-12-31", "x25", 2025)), // x25 is not in the index
    } } };
    expect(reduceCompany(cf, subs).facts.filter((f) => f.metric === "gross_profit")).toEqual([]);
  });
  it("keeps total revenue when a newer filing tags only goods sales", () => {
    const cf = { cik: 9, entityName: "TEST CO", facts: { "us-gaap": {
      Revenues: usd(fact(100e6, "2023-01-01", "2023-12-31", "k23", 2023), fact(120e6, "2024-01-01", "2024-12-31", "k24", 2024)),
      SalesRevenueGoodsNet: usd(fact(40e6, "2025-01-01", "2025-12-31", "k25", 2025)),
    } } };
    const rev = reduceCompany(cf, subs).facts.filter((f) => f.metric === "revenue");
    expect(rev.map((f) => [f.tag, f.value])).toEqual([["us-gaap:Revenues", 100e6], ["us-gaap:Revenues", 120e6]]);
  });
  it("takes tax-exclusive revenue over tax-inclusive for the same period", () => {
    const cf = { cik: 9, entityName: "TEST CO", facts: { "us-gaap": {
      RevenueFromContractWithCustomerIncludingAssessedTax: usd(fact(110e6, "2025-01-01", "2025-12-31", "k25", 2025)),
      RevenueFromContractWithCustomerExcludingAssessedTax: usd(fact(100e6, "2025-01-01", "2025-12-31", "k25", 2025)),
    } } };
    expect(reduceCompany(cf, subs).facts.find((f) => f.metric === "revenue")?.value).toBe(100e6);
  });
});

describe("buildBrief", () => {
  const all = (b: ReturnType<typeof buildBrief>) => [...b.headline.figures, ...b.rows.flatMap((r) => [r.main, r.side])].filter((x): x is FigureSpec => !!x);

  it("prints every figure so it matches its own cells, for every year on file", () => {
    for (const c of [CLS, ANET]) for (const fy of buildBrief(c).years) {
      const figs = all(buildBrief(c, fy));
      expect(figs.length).toBeGreaterThan(8);
      for (const f of figs) expect(verifyFigure(f).status, `${c.ticker} FY${fy} ${f.label} ${f.text}`).toBe("verified");
    }
  });
  it("fails a figure whose printed text drifts from its cell", () => {
    const rev = buildBrief(CLS).rows[0].main!;
    expect(verifyFigure({ ...rev, text: "$12.4B" }).status).toBe("verified"); // rounding to fewer digits is fine
    expect(verifyFigure({ ...rev, text: "$12.38B" }).status).toBe("wrong");
    expect(verifyFigure({ ...rev, text: "12.39%" }).status).toBe("wrong"); // right digits, wrong kind
    expect(verifyFigure({ ...rev, sources: [] }).status).toBe("unverified");
  });
  it("needs a written sign to match the change it claims", () => {
    const g = buildBrief(CLS).rows[0].side!;
    expect(g.text).toBe("+28.5%");
    expect(verifyFigure({ ...g, text: "-28.5%" }).status).toBe("wrong");
  });
  it("writes a headline under 12 words whose numbers come from the cells", () => {
    const h = headline(CLS, 2025);
    expect(h.text).toBe("Celestica's FY2025 operating income rose 73.7% on 28.5% more revenue.");
    expect(wordCount(h.text)).toBeLessThan(12);
    expect(h.figures.map((f) => verifyFigure(f).status)).toEqual(["verified", "verified"]);
    for (const fy of buildBrief(ANET).years) expect(wordCount(headline(ANET, fy).text)).toBeLessThan(12);
  });
  it("formats money at the scale a seller reads", () => {
    expect([fmtMoney(12_390_900_000), fmtMoney(912_000_000), fmtMoney(-19_600_000), fmtMoney(450_000)]).toEqual(["$12.39B", "$912.0M", "-$19.6M", "$450K"]);
  });
});

describe("draft check", () => {
  const statuses = (t: string, c = CLS) => checkDraft(t, c).figures.map((f) => f.status);

  it("passes the draft the code writes", () => {
    for (const c of [CLS, ANET]) {
      const s = checkDraft(draftEmail(c, buildBrief(c).fiscalYear), c).summary;
      expect(s.figures).toBeGreaterThan(5);
      expect(s.verified).toBe(s.figures);
    }
  });
  it("fails last year's numbers under this year's label", () => {
    const r = checkDraft(draftEmail(ANET, 2025, true), ANET);
    const rev = r.figures.find((f) => f.context.includes("booked revenue") && f.raw.startsWith("$"))!;
    expect(rev.status).toBe("wrong");
    expect(r.summary.wrong).toBeGreaterThanOrEqual(5);
  });
  it("never passes a number because the same digits sit in another cell", () => {
    // $12.39B is Celestica's FY2025 revenue; $2.19B its inventory.
    expect(statuses("Inventory in FY2025 was $12.39B. We shipped $12.39B of something.")).toEqual(["wrong", "unsupported"]);
    expect(statuses("In FY2025 revenue was $2.19B and inventory was $12.39B.")).toEqual(["wrong", "wrong"]);
    expect(statuses("In FY2025 revenue was $12.39B and inventory was $2.19B.")).toEqual(["verified", "verified"]);
  });
  it("binds each number to the year in its own clause", () => {
    expect(statuses("Revenue was $9.65B in FY2025 and $12.39B in FY2024.")).toEqual(["wrong", "wrong"]);
    expect(statuses("Revenue was $12.39B in FY2025 and $9.65B in FY2024.")).toEqual(["verified", "verified"]);
    expect(statuses("Revenue was $9.65B.")).toEqual(["wrong"]); // no year: the latest, FY2025
  });
  it("reads direction from the words", () => {
    expect(statuses("Revenue grew 28.5% in FY2025.")).toEqual(["verified"]);
    expect(statuses("Revenue fell 28.5% in FY2025.")).toEqual(["wrong"]);
    expect(statuses("Net loss in FY2025 was $832.5M.")).toEqual(["wrong"]);
    expect(statuses("Net income in FY2025 was $832.5M.")).toEqual(["verified"]);
    expect(statuses("Net income in FY2025 was ($832.5M).")).toEqual(["wrong"]);
  });
  it("flags upper and lower bounds without deciding them", () => {
    expect(statuses("Revenue in FY2025 was at least $12,390,900,000.")).toEqual(["unsupported"]);
    expect(statuses("Revenue in FY2025 was under $10B.")).toEqual(["unsupported"]);
  });
  it("won't pass a number whose citation points to another cell", () => {
    const r = checkDraft("FY2025 revenue was $12.39B [FY2025, us-gaap:InventoryNet, 0001030894-26-000011].", CLS);
    expect(r.figures.map((f) => [f.raw, f.status])).toEqual([["$12.39B", "unsupported"]]);
  });
  it("keeps each clause's year, direction and margin to itself", () => {
    expect(statuses("Revenue in FY2024 was $12.39B and in FY2025 was $12.39B.")).toEqual(["wrong", "verified"]);
    expect(statuses("Revenue fell 28.5%, while revenue grew 28.5% in FY2025.")).toEqual(["wrong", "verified"]);
    expect(statuses("Gross margin was 12.1% and operating margin was 12.1% in FY2025.")).toEqual(["verified", "wrong"]);
    expect(statuses("In FY2025, revenue grew 28.5% and operating income rose 73.7%.")).toEqual(["verified", "verified"]);
  });
  it("reads 'from' and 'vs' as the prior year", () => {
    expect(statuses("Revenue was $12.39B in FY2025, up from $9.65B.")).toEqual(["verified", "verified"]);
    expect(statuses("Revenue rose 28.5% from $9.65B to $12.39B in FY2025.")).toEqual(["verified", "verified", "verified"]);
  });
  it("leaves bounds on increases and declines for review", () => {
    const lazr = JSON.parse(readFileSync(new URL("../public/snapshot/LAZR.json", import.meta.url), "utf8")).company;
    const drop = buildBrief(lazr).fiscalYear; // Luminar's revenue fell in its latest year
    expect(statuses(`Revenue fell by under 1000% in FY${drop}.`, lazr)).toEqual(["unsupported"]);
    expect(statuses(`Revenue fell by more than 1000% in FY${drop}.`, lazr)).toEqual(["unsupported"]);
    expect(statuses("Revenue fell by under 50% in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Revenue grew by more than 25% in FY2025.")).toEqual(["unsupported"]);
  });
  it("needs every citation to resolve, across several brackets", () => {
    expect(statuses("FY2025 revenue was $12.39B [FY2024, us-gaap:InventoryNet, 0001030894-26-000011].")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was $12.39B [FY2025, us-gaap:Revenues, 0000000000-26-000001].")).toEqual(["unsupported"]);
    const rev = (fy: number) => CLS.facts.find((f) => f.metric === "revenue" && f.fiscalYear === fy)!;
    const cite = (fy: number) => `[FY${fy}, ${rev(fy).tag}, ${rev(fy).accession}]`;
    expect(statuses(`Revenue grew +28.5% in FY2025 ${cite(2025)} ${cite(2024)}.`)).toEqual(["verified"]);
  });
  const snap = (t: string) => JSON.parse(readFileSync(new URL(`../public/snapshot/${t}.json`, import.meta.url), "utf8")).company;
  it("passes the page's own draft for every example company, and fails its stale twin", () => {
    for (const t of ["CLS", "LAZR", "ANET", "MRCY", "FORM", "RMD", "ENPH"]) {
      const c = snap(t);
      const fy = buildBrief(c).fiscalYear;
      const fresh = checkDraft(draftEmail(c, fy), c).summary;
      expect([t, fresh.verified]).toEqual([t, fresh.figures]);
      expect(checkDraft(draftEmail(c, fy, true), c).summary.wrong).toBeGreaterThanOrEqual(5);
    }
  });
  it("signs levels: a loss is negative, an unsigned margin is positive", () => {
    expect(statuses("FY2025 net loss: $832.5M.")).toEqual(["wrong"]);
    const lazr = snap("LAZR");
    expect(statuses("Net loss of more than $300M in FY2025.", lazr)).toEqual(["unsupported"]);
    expect(statuses("Net income was above -$300M in FY2025.", lazr)).toEqual(["unsupported"]);
    expect(statuses("Net income was below -$300M in FY2025.", lazr)).toEqual(["unsupported"]);
    const gm = checkDraft("Gross margin was 1.0% in FY2025.", lazr).figures[0].cell!.display;
    const neg = gm.match(/-[\d.]+%/)?.[0];
    if (neg) expect(statuses(`Gross margin was ${neg.slice(1)} in FY2025.`, lazr)).toEqual(["wrong"]);
  });
  it("reads 'no less than' and binds '$X in inventory' to inventory", () => {
    expect(statuses("Revenue grew no less than 30% in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Revenue reached $12.39B with $12.39B in inventory in FY2025.")).toEqual(["verified", "wrong"]);
    expect(statuses("Revenue reached $12.39B with $2.19B in inventory in FY2025.")).toEqual(["verified", "verified"]);
  });
  it("leaves shapes it can't read grey, never green", () => {
    const lazr = snap("LAZR");
    expect(statuses("Net loss fell 34.1% in FY2025.", lazr)).toEqual(["unsupported"]);
    expect(statuses("Net loss increased 34.1% in FY2025.", lazr)).toEqual(["unsupported"]);
    expect(statuses("Revenue increased by $12.39B in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Gross margin increased by 12.1% in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Q4 FY2025 revenue was $12.39B.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was 12.39 billion euros.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was $12.39B [10-K 0000000000-26-000001, Item 1].")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue grew 28.5% compared with FY2023.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue grew 28.5% from FY2024.")).toEqual(["verified"]);
  });
  it("handles negation, 'negative', mixed directions, base years and shared amounts", () => {
    const lazr = snap("LAZR"), anet = snap("ANET");
    expect(statuses("Revenue recorded an increase of $12.39B in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Gross margin was 12.1% higher in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("Revenue was $12.39B in FY2025 versus FY2024 revenue of $12.39B.")).toEqual(["verified", "wrong"]);
    expect(statuses("FY2025 revenue grew 28.6% versus the FY2023 level.", anet)).toEqual(["unsupported"]);
    expect(statuses("Gross margin was negative 12.1% in FY2025.")).toEqual(["wrong"]);
    expect(statuses("Gross margin was negative 118.5% in FY2025.", lazr)).toEqual(["verified"]);
    expect(statuses("Revenue fell 28.5% despite higher inventory in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was not above $12B.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was not above $13B.")).toEqual(["unsupported"]);
    expect(statuses("Gross profit and operating income were both $1.04B in FY2025.")).toEqual(["unsupported"]);
    expect(statuses("FY2025 revenue was between $12B and $13B.")).toEqual(["unsupported", "unsupported"]);
  });
  it("leaves counts and unnamed percentages unchecked, never passed", () => {
    expect(statuses("Celestica has 26,000 employees and grew a lot, about 40%.")).toEqual(["unsupported", "unsupported"]);
  });
});

describe("manufacturers in 10-K text", () => {
  it("rejoins a sentence the HTML broke before a capitalised name", () => {
    const ms = findMentions(htmlToText("<p>We no longer use</p><p>Celestica for final assembly of our products.</p>"), "TEST CO");
    expect(ms[0].sentences[0].text).toBe("We no longer use Celestica for final assembly of our products.");
    expect(ms[0].role).toBe("relationship change");
  });
  // Sentences as they appear in public 10-Ks filed 2025 to 2026.
  const luminar = [
    "We have entered into agreements to enable series production of our Iris LiDAR sensors with Celestica and Fabrinet, whereby Fabrinet is responsible for assembly and testing of our transceiver sub-component.",
    "On November 1, 2025, Celestica sent to us a notice of termination of the master services agreement and equipment and tooling agreement between Celestica and a subsidiary of the Company.",
  ].join(" ");
  it("finds each name with its most telling sentence and a role", () => {
    const m = findMentions(luminar, "Luminar Technologies, Inc.");
    expect(m.map((x) => [x.name, x.role])).toEqual([["Celestica", "relationship change"], ["Fabrinet", "supply chain"]]);
    expect(m[0].count).toBe(3); // times the name appears
  });
  it("skips the filer naming itself and ignores common words", () => {
    expect(findMentions("Celestica competes with Jabil Inc. in EMS.", "CELESTICA INC.").map((x) => x.name)).toEqual(["Jabil"]);
    expect(findMentions("We use flex circuits and a benchmark rate. Our FlexPod line grew.", "X Corp")).toEqual([]);
  });
  it("tags roles with plain keyword rules", () => {
    expect(roleOf("In the aerospace and defense electronics market, we compete primarily against other component suppliers such as Celestica Inc.")).toBe("competitor");
    expect(roleOf("Mr. Colpron serves as a director of Celestica Inc.")).toBe("people link");
    expect(roleOf("Our primary manufacturing partners are Jabil Inc., Sanmina Corporation and Foxconn Hon Hai.")).toBe("supply chain");
  });
  it("rejoins a sentence the HTML broke across lines", () => {
    const m = findMentions("This expanded partnership with TPK was accretive to our contract\nmanufacturing relationships with Celestica and Fabrinet.", "X");
    expect(m[0].sentences[0].text).toBe("This expanded partnership with TPK was accretive to our contract manufacturing relationships with Celestica and Fabrinet.");
  });
  it("still reports a name the HTML split away from any whole sentence", () => {
    const text = htmlToText("<p>Our manufacturers include</p><p>Celestica and Jabil.</p>");
    expect(findMentions(text, "X Corp").map((m) => m.name)).toEqual(["Celestica", "Jabil"]);
  });
  it("reads an ended relationship as a change, not as supply chain", () => {
    expect(roleOf("We no longer manufacture products with Celestica.")).toBe("relationship change");
    expect(findMentions(htmlToText("<p>We ended our</p><p>manufacturing relationship with Celestica.</p>"), "X")[0].role).toBe("relationship change");
  });
  it("drops line-break fragments that aren't whole sentences", () => {
    const m = findMentions("Celestica sent us a notice of termination of the agreement and\nOn November 1, 2025, Celestica sent us a notice of termination.", "X");
    expect(m[0].sentences.map((s) => s.text)).toEqual(["On November 1, 2025, Celestica sent us a notice of termination."]);
  });
});

describe("MCP route", () => {
  it("lists the three tools without touching the network", async () => {
    const res = await mcpRoute(new Request("http://x/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }));
    const body = await res.text();
    const msg = JSON.parse(body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
    expect(msg.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["check_draft", "find_manufacturers", "get_account_brief"]);
  });
});

describe("api input checks", () => {
  it("refuses a filing reference that isn't one before fetching anything", async () => {
    const res = await mentionsRoute(new Request("http://x/api/mentions?cik=1&accession=../../etc&doc=a.htm"));
    expect(res.status).toBe(400);
  });
});
