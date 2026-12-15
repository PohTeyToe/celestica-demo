// Freeze the ISO 4217 maintenance agency's List One and English CLDR
// singular/plural names so browsers and the MCP server read the same terms.
import { writeFileSync } from "node:fs";

const source = "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml";
const res = await fetch(source);
if (!res.ok) throw Error("Currency table HTTP "+res.status);
const xml = await res.text();
const date = xml.match(/Pblshd="([^"]+)"/)?.[1];
const currencies = new Map<string,string[]>();
for (const [entry] of xml.matchAll(/<CcyNtry>[\s\S]*?<\/CcyNtry>/g)) {
  const code = entry.match(/<Ccy>([A-Z]{3})<\/Ccy>/)?.[1];
  const name = entry.match(/<CcyNm[^>]*>([^<]+)<\/CcyNm>/)?.[1].trim();
  if (!code || !name || currencies.has(code)) continue;
  const fmt = new Intl.NumberFormat("en",{style:"currency",currency:code,currencyDisplay:"name"});
  const names = new Set([name.toLowerCase()]);
  for (const n of [1,2]) {
    const label = fmt.formatToParts(n).find(part=>part.type === "currency")!.value;
    if (label !== code) names.add(label.toLowerCase());
  }
  currencies.set(code,[...names]);
}
if (!date || !currencies.has("USD") || currencies.size < 150) throw Error("Incomplete currency list");
const lines = [...currencies].sort(([a],[b])=>a.localeCompare(b)).map(([code,names])=>'  "' + code + '": '+JSON.stringify(names));
writeFileSync(new URL("../data/currencies.json",import.meta.url),"{\n"+lines.join(",\n")+"\n}\n");
console.log(date,currencies.size);
