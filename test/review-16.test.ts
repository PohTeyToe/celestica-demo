import { account } from "./draft-fixtures.ts";
import { historical, unchecked } from "./expect-reading.ts";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkDraft } from "../src/draft-check.ts";
import type { Company } from "../src/model.ts";

const read = (name:string)=>JSON.parse(readFileSync(new URL("../"+name+".json",import.meta.url),"utf8"));
const companies = new Map<string,Company>();
function check(text:string,ticker="CLS") {
  if (!companies.has(ticker)) companies.set(ticker,read("public/snapshot/"+ticker).company);
  const {figures} = checkDraft(text,companies.get(ticker)!);
  for (const row of figures) expect(text.slice(row.start,row.end)).toBe(row.raw);
  return figures;
}

type Draft = [string,string,string,string,[string,string,string,string,string][]];
const cases:Draft[] = read("test/fixtures/review-16").drafts;
it.each(cases)("review 16 %s %s %s",(_,ticker,kind,text,labels)=>{
  const rows = check(text,ticker);
  expect(rows,text).toHaveLength(labels.length);
  for (const [i,[amount,truth,prior]] of labels.entries()) {
    if (amount) expect(rows[i].raw).toBe(amount);
    const verdict = truth==="S" ? "same" : truth==="D" ? "different" : "no_cell";
    // Ordinary claims can still be outside the grammar. Never reverse the
    // label, lose a pre-round-19 comparison or silently drop an amount.
    if (truth==="N") unchecked(rows[i],text);
    else if (kind.startsWith("trap:") || prior!=="NoCell" || rows[i].status!=="no_cell") {
      expect(rows[i].status,text).toBe(verdict);
    }
  }
});

const traps:[string,string,string,string,string][] = read("test/fixtures/traps-21").drafts;
it.each(traps)("new %s trap %s",(family,word,ticker,text)=>{
  const rows = check(text,ticker);
  historical(rows,"N",text);
  const {unread}=checkDraft(text,account(ticker));
  expect([...unread.map(n=>n.text),...rows[0].unread ?? []].join(" "),family).toContain(word);
});

const claim = "FY2025 revenue was $12.39B";
it.each(["I wish","I heard that","I'm told that","I bet","I hope","I imagine","Feels like","Sounds like",
  "Looks like","I surmise","We suspect","They forecast","We're targeting","They missed","They hoped for",
  "Although","Unless","Not true:","Hypothetically,","Wrong:","Assuming no loss,","In Ontario,","Provided,",
  "Ignoring the divestiture,","Contrary to the 10-K,","Santa Clara only,","In the Q4 report,","Per the 10-Q,",
  "According to a competitor's annual report,","In the revised 10-K,","(Absent the tax credit)"])("rejects %s",intro=>{
  const text = intro+" "+claim+".";
  historical(check(text),"N",text);
});
it.each(["I saw","I read that","We noticed","We found that","I checked","I confirmed","I can confirm",
  "The 10-K shows","FYI","So","Ok","BTW","Heads up,","Also,","For context,","For your QBR,",
  "Per the 10-K,","In the annual report,","(per the 10-K)","Saw in the annual report that"])("quotes %s",intro=>{
  const [r]=check(intro+" "+claim+".");
  expect(r.status).toBe("same");
  if (/^(?:Per the 10-K|In the annual report|\(per the 10-K)/.test(intro)) expect(r.unread).toBeUndefined();
  else expect(r.description).toContain(intro.replace(/^\(|[,)]$/g,""));
});
it.each(["(per the 10-K)","(source: 10-K)",", nice",", which is wild"," and that's huge"," (congrats!)"])("shows %s",tail=>{
  const [r]=check(claim+tail+".");
  expect(r.status).toBe("same");
  if (tail.includes("per the 10-K")) expect(r.unread).toBeUndefined();
  else expect(r.description).toContain(tail.replace(/^[ (,]+|\)$/g,""));
});
it.each(["posted","reported","booked","generated","had","did","made","earned","brought in","came in at",
  "landed at","clocked in at","hit","reached"])("accepts the past reporting predicate %s",verb=>{
  expect(check("Celestica "+verb+" $12.39B of revenue in FY2025.")).toMatchObject([{status:"same"}]);
});
it.each(["Jabil is the main rival.","We met Google's infra team.","Our distributor is Arrow.",
  "Ventanor submitted the quote.","We met Hanleigh.","Quincera is growing."])("scopes third person after %s",line=>{
  for (const sentence of ["Their "+claim+".","They posted $12.39B of revenue in FY2025.","The company's "+claim+"."]) {
    expect(check(line+" "+sentence)).toMatchObject([{status:"no_cell"}]);
    expect(check(line+"\n\n"+sentence)).toMatchObject([{status:"same"}]);
  }
  expect(check(line+" Celestica's "+claim+".")).toMatchObject([{status:"same"}]);
});
it.each(["Thanks for everything this year!","Thanks for everything this quarter!","I'll send everything from our Q1 review tomorrow."])("quotes the neighbouring sentence in %s",note=>{
  const [r] = check(claim+". "+note);
  expect(r.status).toBe("same");
  expect(checkDraft(claim+". "+note,account("CLS")).unread.map(n=>n.text)).toContain(note);
});
it.each(["Figures below are what we forecast.\n- "+claim,"Numbers below are what we projected.\n- "+claim+"\n- "+claim,
  claim+", the number you budgeted.","Here is what we forecast: FY2025 revenue of $12.39B.",
  "We're targeting FY2025 revenue of $12.39B.",claim+". The number you budgeted.",
  "Everything here is pro forma.\n\n"+claim,claim+", NICE.",claim+", Nice."])("keeps attribution in %s",text=>{
  historical(check(text),"N".repeat(text.match(/\$/g)!.length),text);
});

it.each([
  ["FY2025 summary —\n- Revenue $12.39B\n- Net income $832.5M","ss"],
  ["FY2025 adjusted figures —\n- Revenue $12.39B\n- Net income $832.5M","nn"],
  ["From the filing:\nMeasures    FY2025\nRevenue    $12.39B\nNet income    $823.5M","sd"],
  ["Forecast:\nMeasure\tFY2025\nRevenue\t$12.39B\nNet income\t$832.5M","nn"],
  ["From the filing:\nMetrics\tFY25\tFY24\nRevenue\t$12.39B\t$9.65B","nn"],
  ["X. Revenue was $12.39B in FY2025.","n"],
  ["For the board, FY2025 revenue was $12.39B, solid year.","s"],
  ["Q. Revenue was $12.39B in FY2025.","n"],
  ["Inventory for FY25 was $2.19B. Their FY25 revenue was $12.39B.","ss"],
  ["Hi Jabil, their FY25 revenue was $12.39B.","n"],
  ["Celestica was the buyer. Their FY25 revenue was $12.39B.","s"],
  ["Revenue was $12.39B in FY2025, i.e. a record year.","s"],
  ["Their FY2025 revenue was $12.39B, which is hypothetical.","n"],
  ["Yesterday's sales were disputed. Their FY25 revenue was $12.39B.","n"],
])("keeps labels, address and attribution distinct in %s",(draft,codes)=>{
  historical(check(draft),codes,draft);
});

type Variant = [string,string,string,string];
const variants:Variant[] = read("test/fixtures/perturbations-21").drafts;
it.each(variants)("perturbation %s %s %s",(_,ticker,text,codes)=>{
  historical(check(text,ticker),codes,text);
});

const refusals: [string,string,string,string][] = [
  ...cases.filter(([, ,kind,,rows])=>kind.startsWith("trap:") && rows[0][1]==="N").map(([id,t,k,d]):[string,string,string,string]=>[id,t,k,d]),
  ...traps.map(([kind,word,ticker,text]):[string,string,string,string]=>[word,ticker,kind,text]),
];
for (const [id,ticker,,text] of refusals) {
  if (/^[^$,:;—()]+, FY/.test(text)) {
    it.each([" ", "\n"])("reads the same opener across whitespace "+id+" %j",space=>{
      const wrapped = text.replace(", FY",","+space+"FY");
      historical(check(wrapped,ticker),"N",wrapped);
    });
  }
}
it.each(traps.filter(([kind])=>kind==="antecedent"))("respects an accented initial for %s %s",(_,word,ticker,text)=>{
  expect(check(text.replace(word,"É"+word.slice(1)),ticker)).toMatchObject([{status:"no_cell"}]);
});

it.each(["Not True","False","Incorrect","Wrong","No","Contrary To The Filing","Untrue","In Ontario",
 "Under IFRS","From Ontario","Across Yorkshire","In Paris","If approved","Excluding Canada","Allegedly"])(
  "does not treat %s as an address",head=>{
    for (const sep of [", ",",\n",": ",":\n"]) {
      const text = head+sep+claim+".";
      unchecked(check(text)[0],text);
    }
  },
);

it.each(["Per the 10-K","For your QBR","For the board","In the annual report","As reported"])(
  "keeps the same source or audience across wraps for %s",intro=>{
    for (const sep of [", ",",\n",": ",":\n"]) {
      const [row]=check(intro+sep+claim+".");
      expect(row.status,intro+sep).toBe("same");
      if (/^(?:Per the 10-K|In the annual report)/.test(intro)) expect(row.unread).toBeUndefined();
      else expect([...(row.unread ?? []),...checkDraft(intro+sep+claim+".",account("CLS")).unread.map(n=>n.text)].join(" ")).toContain(intro);
    }
  },
);
it.each(["In Ontario","Excluding Toronto","Under IFRS","From Jabil","Hypothetically","Wrong"])(
  "does not treat %s as a second recipient",intro=>{
    for (const hello of ["Hi Dana, ","Dear ","Hello Dana & ","Dana, "]) {
      for (const sep of [", ",",\n"]) {
        const text=hello+intro+sep+claim+".";
        historical(check(text),"N",text);
      }
    }
  },
);

it.each(["Which excludes fees.","Which was a projection.","Which includes an estimate."])(
  "recognizes a relative pronoun with its own predicate in %s",note=>{
    historical(check(claim+". "+note),"N",claim+". "+note);
  },
);

it.each(["Note that it excludes acquisitions.","Remember that they omit fees.","Caution: this excludes freight."])(
  "checks the subject of the embedded clause in %s",note=>{
    historical(check(claim+". "+note),"N",claim+". "+note);
  },
);
