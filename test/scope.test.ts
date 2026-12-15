import { unchecked } from "./expect-reading.ts";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft, summaryText } from "../src/draft-check.ts";
import type { Company, Metric } from "../src/model.ts";

const mercury: Company = JSON.parse(readFileSync(new URL("../public/snapshot/MRCY.json", import.meta.url),"utf8")).company;
const check = (text: string) => checkDraft(text,mercury);
const claim = "FY2025 revenue was $912.0M.";
const address = "Mercury Systems · FY2025 Revenue (year ended June 27, 2025, USD, annual, as filed)";

// Independent inventory of the supported phrases and Mercury's source cells.
type Example = {phrase:string; amount:string; metric:Metric; label:string};
const examples: Example[] = [];
function levels(phrases: string[], amount:string, metric:Metric, label:string, growth=true) {
  for (const phrase of phrases) {
    examples.push({phrase,amount,metric,label});
    if (growth) for (const word of ["growth","change"]) {
      examples.push({phrase:phrase+" "+word, amount:"9999%",metric,label:label+" growth"});
    }
  }
}
levels(["revenue","revenues","total revenue","sales","top line"],"$912.0M","revenue","Revenue");
levels(["gross profit"],"$254.5M","gross_profit","Gross profit");
levels(["operating income"],"-$19.6M","operating_income","Operating income (loss)");
levels(["operating loss"],"$19.6M","operating_income","Operating income (loss)",false);
levels(["operating profit"],"$19.6M","operating_income","Operating income (loss)",false);
levels(["net income","net earnings"],"-$37.9M","net_income","Net income (loss)");
levels(["net loss"],"$37.9M","net_income","Net income (loss)",false);
levels(["net profit"],"$37.9M","net_income","Net income (loss)",false);
levels(["R&D","R&D expense","R and D","research and development"],"$67.6M","rd_expense","R&D expense");
levels(["capex","capital spending","capital expenditure","capital expenditures","capital spend"],"$19.8M","capex","Capital spending");
levels(["inventory","inventories"],"$332.9M","inventory","Inventory");
levels(["gross margin","gross margins"],"27.9%","gross_profit","Gross margin",false);
levels(["operating margin","operating margins"],"-2.2%","operating_income","Operating margin",false);
levels(["net margin","net margins"],"-4.2%","net_income","Net margin",false);
levels(["R&D share of revenue","R&D as share of revenue","R&D as a share of revenue"],"7.4%","rd_expense","R&D as share of revenue",false);
levels(["capex as a share of revenue","capital spending as a share of revenue"],"2.2%","capex","Capital spending as share of revenue",false);

const modifiers = ["deferred","unearned","services","product","subscription","recurring","segment","licence","international","retail","forecast","adjusted","non-GAAP","normalized","core","online"];
it.each(examples)("resolves the entire phrase $phrase", ({phrase,amount,metric,label}) => {
  const status = amount === "9999%" || phrase === "operating profit" || phrase === "net profit" ? "different" : "same";
  const {figures} = check(`FY2025 ${phrase} was ${amount}.`);
  expect(figures).toMatchObject([{raw:amount,metric,status,cell:{label,fiscalYear:2025,company:"Mercury Systems",currency:"USD",period:"annual",basis:"as filed"}}]);
  expect(figures[0].cell!.inputs[0].metric).toBe(metric);
  expect(figures[0].description).toContain(address.replace("Revenue",label));
});

function rejected(text: string, word: string) {
  const {figures} = check(text);
  expect(figures,text).toHaveLength(1);
  expect(figures[0].status,text).toBe("no_cell");
  expect(figures[0].cell,text).toBeUndefined();
  if (word === "up to") {
    expect(figures[0].description,text).toBe('No cell. "up to" gives a limit.');
  } else {
    expect(figures[0].description,text).toContain(word);
    expect(figures[0].description,text).toMatch(/^No cell\. .*".+"\.$/);
  }
}

it.each(examples)("doesn't salvage $phrase from a different measure", ({phrase,amount}) => {
  for (const word of modifiers) {
    rejected(`FY2025 ${word} ${phrase} was ${amount}.`,word);
    rejected(`FY2025 ${phrase} ${word} was ${amount}.`,word);
    rejected(`Mercury posted ${amount} in FY2025 ${word} ${phrase}.`,word);
  }
  rejected(`FY2025 ${phrase} backlog was ${amount}.`,"backlog");
});

it.each(["a maximum of","a minimum of","up to","at most","at least","capped at","as much as","as little as","almost","close to","in excess of","north of","south of","just shy of","somewhere near","in the neighborhood of","nearly","above","under","more than"])("quotes the attached bound %s", word => {
  for (const amount of ["$912.0M","$912.1M","USD 913,000,000"]) rejected(`FY2025 revenue was ${word} ${amount}.`,word);
});
it.each(["per diluted share","per basic share","per customer","per machine","per unit","each","year-to-date","for the year to date","in Thai baht","continuing operations only","on an annualized basis","denominated in US cents","for the current interim period","annualised","for Netflix","in constant dollars","CAD","EUR","₩"])("rejects unit or period %s",word => {
  for (const join of [" ","\n","\r\n","\u00a0"]) {
    const text="FY2025 revenue was $912.0M"+join+word+".";
    if (join.includes("\n")) unchecked(check(text).figures[0],text);
    else rejected(text,word);
  }
});
it.each(["EUR","CAD","NZD","GBP","C$","A$","¥","€","₹","CHF","GBP£","CAN$","ZAR"])("rejects currency %s",symbol => {
  rejected(`FY2025 revenue was ${symbol} $912.0M.`,symbol);
  rejected(`FY2025 revenue was ${symbol} 912 million.`,symbol);
  rejected(`FY2025 revenue was $912.0M ${symbol}.`,symbol);
});
it.each(["Apple","apple","Apple’s","Acme Corp.","ResMed","Berkshire Hathaway","Netflix","AAPL","Mercury Marine","Johnson & Johnson","ABC's"])("requires the selected company in subject position for %s", name => {
  rejected(`${name} FY2025 revenue was $912.0M.`,name);
  rejected(`FY2025 ${name} revenue was $912.0M.`,name);
  rejected(`${name} revenue was $912.0M in FY2025.`,name);
});

it.each([
  ["The amount belongs to Netflix.","N"],["The amount belongs to Boeing.","N"],
  ["The amount is measured in Thai baht.","N"],["The amount represents the year to date.","N"],
  ["The amount is predicted.","N"],["Scratch that.","S"],["The prior claim is false.","S"],
  ["That was FY2024.","S"],["Both figures are in CAD.","N"],["For 3 months.","N"],
  ["Per diluted share.","N"],["Ignore the preceding amounts.","S"],
])("quotes same-paragraph notes and references: %s",(note)=>{
  for (const text of [claim+" "+note,claim+"\n"+note,claim.padEnd(20000)+"\n"+note]) {
    expect(check(text).figures,text.slice(-100)).toMatchObject([{raw:"$912.0M",status:"same",unread:[note.slice(0,-1)]}]);
  }
  const [outside] = check(claim+"\n\n"+note).figures;
  expect(outside.status).toBe("same");
  expect(!!outside.unread).toBe(/amount|figures|that/i.test(note));
  for (const text of ["## "+note+"\n"+claim,"Apple:\n"+claim+"\n* "+note]) unchecked(check(text).figures[0],text);
});

it("requires recognised wording in each slot, including inside the number", () => {
  for (const text of [
    "FY2025 unlisted revenue was $912M.","FY2025 revenue unlisted was $912M.",
    "FY2025 revenue was unlisted $912M.","FY2025 revenue was USD unlisted 912 million.","FY2025 revenue was $912 unlisted million.",
    "FY2025 revenue was $912 million unlisted dollars.","FY2025 revenue was $912 million dollars unlisted.",
    "Revenue was $912M unlisted in FY2025.","Mercury posted $912M in FY2025 revenue unlisted.",
  ]) rejected(text,"unlisted");
  expect(check("unlisted FY2025 revenue was $912M.").figures).toMatchObject([{status:"same",unread:["unlisted"]}]);
});

it("quotes the local words and never borrows a year from another sentence", () => {
  expect(check("Revenue was $912M.").figures).toMatchObject([{status:"different",fiscalYear:2026}]);
  for (const text of ["FY2025. Revenue was $912M.","Revenue was $912M. For FY2025."]) {
    expect(check(text).figures).toMatchObject([{status:"no_cell",description:"No cell. No fiscal year in this sentence."}]);
  }
  expect(check("FY2025 revenue was $912.0M per diluted share.").figures[0].description).toBe('No cell. I don\'t read "per diluted share".');
});

it("ties displayed precision, sign and counts to individual cells", () => {
  const report = check([claim,"FY2025 revenue growth was 9%.","FY2025 revenue was $912,020,000.","FY2025 revenue was $0B.","FY2025 revenue grew $912M.","FY2025 gross margin was $27.9M."].join(" "));
  expect(report.figures.map(f=>f.status)).toEqual(["same","same","same","different","no_cell","no_cell"]);
  const notes = ["FY2025 revenue grew $912M","FY2025 gross margin was $27.9M"];
  expect(report.nearby.map(n=>n.text)).toEqual(notes);
  for (const row of report.figures.slice(0,4)) expect(row.unread).toEqual(notes);
  expect(report.figures[0].description).toBe("Number matches the filing ($912.0M). Unread text nearby, listed above. · "+address);
  expect(report.figures[1].description).toContain("rounded to a whole percent (filing 9.2%)");
  expect(report.figures[2].description).toBe("Number matches the filing ($912,020,000). Unread text nearby, listed above. · "+address);
  expect(report.figures[3].description).toBe("Number differs, filing says $912.0M. Unread text nearby, listed above. · "+address);
  expect(summaryText(report.summary)).toBe("3 matching · 1 differing · 2 no cell · 4 with unread text");
  expect(summaryText(check("").summary)).toBe("0 matching · 0 differing · 0 no cell · 0 with unread text");
});

it("still compares recorded estimates while leaving bounds unread", () => {
  for (const marker of [": ~",": about "]) {
    const report = check("FY2025 revenue"+marker+"$989M. FY2025 revenue"+marker+"$912M.");
    expect(report.figures.map(f => f.status)).toEqual(["different","same"]);
    rejected("FY2025 deferred revenue"+marker+"$912M.","deferred");
    rejected("FY2025 revenue"+marker+"$912M CAD.","CAD");
  }
  rejected("FY2025 revenue: almost $912M.","almost");
  rejected("FY2025 revenue: about a maximum of $912M.","maximum");
  rejected("FY2025 revenue up to $912M.","up to");
  expect(check("FY2025 revenue was $912M to $913M.").figures.map(f=>f.status)).toEqual(["no_cell","no_cell"]);
});

it("keeps the stated year inside the claim, even after a heading", () => {
  expect(check("## Apple\nMercury reported FY2025 revenue of $912M.").figures).toMatchObject([{status:"same",unread:["## Apple"]}]);
  for (const lead of ["FY2025","FY2025:"]) {
    expect(check(lead+"\nRevenue was $912M.").figures).toMatchObject([{status:"same",fiscalYear:2025}]);
  }
});

it("separates headings and list items but keeps an attached footnote", () => {
  for (const note of ["## Notes in EUR","* The amount belongs to Netflix."]) {
    expect(check("FY2025 revenue was $912M\n"+note).figures.map(f=>f.status)).toEqual(["same"]);
  }
  expect(check("FY2025 revenue was $912M\n[^1]: The amount is measured in baht.").figures).toMatchObject([{status:"same",unread:["[^1]: The amount is measured in baht"]}]);
});

it.each(examples)("reads seller introductions and connectors for $phrase", ({phrase,amount,metric,label}) => {
  const status = amount === "9999%" || phrase === "operating profit" || phrase === "net profit" ? "different" : "same";
  const cases = [
    ["Hi Sam,\nI saw Mercury’s", "came in at"],
    ["Hello Mercury, I noticed Mercury Systems’", "was"],
    ["Dear José,\nI read that your", "hit"],
    ["Congrats on your", "of"],
    ["According to your 10-K, your", "is"],
    ["Per your annual report, MRCY", "at"],
    ["I saw you posted", "of"],
    ["Mercury Systems reported", "of"],
    ["MRCY’s", "were"],
    ["Mercury", "reached"],
    ["Your", "totaled"],
    ["Your", "reported"],
    ["Your", "posted"],
  ];
  for (const [intro,verb] of cases) {
    const text = `${intro} FY2025 ${phrase} ${verb} ${amount}. Could we talk Thursday?`;
    expect(check(text).figures,text).toMatchObject([{raw:amount,metric,status,cell:{label,fiscalYear:2025}}]);
  }
  const combined = `You reported FY2025 revenue of $912.0M and ${phrase} of ${amount}.`;
  expect(check(combined).figures,combined).toMatchObject([{status:"same"},{raw:amount,metric,status,cell:{label,fiscalYear:2025}}]);
});

// Insert each unfamiliar token into each new grammatical slot. Both figures
// of an unreadable sentence stay neutral. A separate sentence still compares.
const slots = [
  "Hi Sam ?, I saw your FY2025 revenue hit $912.0M.",
  "Hi MRCY, I ? saw your FY2025 revenue hit $912.0M.",
  "Hello Mercury, I noticed ? FY2025 revenue came in at $912.0M.",
  "I read ? that MRCY FY2025 revenue was $912.0M.",
  "Congrats ? on your FY2025 revenue of $912.0M.",
  "According to your ? 10-K, FY2025 revenue was $912.0M.",
  "Per your annual ? report, FY2025 revenue reached $912.0M.",
  "You ? posted FY2025 revenue of $912.0M.",
  "I saw your FY2025 ? revenue totaled $912.0M.",
  "Your FY2025 revenue came ? in at $912.0M.",
  "Your FY2025 revenue rose ? to $912.0M.",
  "Your FY2025 revenue hit ? $912.0M.",
  "FY2025 revenue was $912.0M, ? up 9.2%.",
  "FY2025 revenue was $912.0M, up ? 9.2% from FY2024.",
  "FY2025 revenue was $912.0M, up 9.2% ? from FY2024.",
  "FY2025 revenue was $912.0M, up 9.2% year over ? year.",
  "FY2025 revenue was $912.0M, up 9.2% on the ? year.",
  "FY2025 revenue was $912.0M, up 9.2% over the prior year ?.",
  "You reported FY2025 revenue of $912M and a ? net loss of $37.9M.",
  "Mercury reported FY2025 revenue of $912M and a net loss ? of $37.9M.",
  "Your FY2025 net loss was ? $37.9M.",
  "You lost ? $37.9M in FY2025.",
  "Mercury lost $37.9M ? in FY2025.",
  "Your FY2025 revenue grew ? 9.2%.",
];
const unlisted = ["nearly","almost","projected","quarterly","never","Netflix's","apparently","per share","as much as","adjusted"];
it.each(slots.flatMap(slot => unlisted.map(word=>slot.replace("?",word))))("rejects extra words in %s", sentence => {
  const rows = check(sentence+" "+claim).figures;
  expect(rows).toHaveLength(sentence.match(/[$%]/g)!.length+1);
  expect(rows.at(-1)?.status).toBe("same");
  for (const row of rows.slice(0,-1)) unchecked(row,sentence);
});

// The FY2025 rates and trends below come from the saved FY2023–25 statements.
// Changes in margins and growth rates compare two ratios, never two dollar levels.
const rates: Record<Metric,string> = {
  revenue:"9.2%", gross_profit:"29.9%", operating_income:"86.7%", net_income:"72.5%",
  rd_expense:"-33.2%", capex:"-42.3%", inventory:"-0.7%",
};
it.each(examples)("checks the move to a stated level for $phrase", ({phrase,amount,metric,label}) => {
  const written = amount === "9999%" ? rates[metric] : amount;
  const down = ["rd_expense","capex","inventory"].includes(metric) || ["net loss","operating loss"].includes(phrase);
  const profitOnLoss = phrase === "net profit" || phrase === "operating profit";
  for (const [verb,decline] of [["grew",false],["rose",false],["fell",true],["declined",true]] as const) {
    const text = `I saw your FY2025 ${phrase} ${verb} to ${written}.`;
    const status = !profitOnLoss && decline === down ? "same" : "different";
    expect(check(text).figures,text).toMatchObject([{raw:written,status,cell:{label}}]);
  }
});
