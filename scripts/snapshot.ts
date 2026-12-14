// Saves the example companies through the same API code the site uses, so the first screen paints
// from real EDGAR data with no wait. The page then refreshes each one live.
// Run: node scripts/snapshot.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { GET as company } from "../api/company.ts";
import { GET as mentions } from "../api/mentions.ts";
import { EXAMPLES } from "../src/examples.ts";

const dir = new URL("../public/snapshot/", import.meta.url);
mkdirSync(dir, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const ex of EXAMPLES) {
  const res = await company(new Request(`http://x/api/company?cik=${ex.cik}`));
  const c = await res.json();
  if (!res.ok) throw new Error(`${ex.ticker}: ${c.error}`);
  Object.assign(c, { ticker: ex.ticker, name: ex.name }, ex.segment ? { segment: ex.segment, market: ex.segment.label, segmentNote: "our pick" } : {});
  let m = { url: "", mentions: [] as unknown[] };
  if (c.latest10K) {
    const doc = c.latest10K.documentUrl.split("/").at(-1);
    const r = await mentions(new Request(`http://x/api/mentions?cik=${c.cik}&accession=${c.latest10K.accession}&doc=${doc}`));
    m = await r.json();
  }
  writeFileSync(new URL(`${ex.ticker}.json`, dir), JSON.stringify({ company: c, mentions: m }) + "\n");
  console.log(`${ex.ticker}: ${c.facts.length} cells, ${m.mentions.length} manufacturers named`);
  await sleep(400);
}
