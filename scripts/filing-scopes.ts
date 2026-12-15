// Refresh the offline examples using their exact saved filing accessions.
import { readFileSync, writeFileSync } from "node:fs";
import { EXAMPLES } from "../src/examples.ts";
import { loadMentions } from "../api/_load.ts";

const index:Record<string,string[]> = {};
for (const {ticker} of EXAMPLES) {
  const file = new URL("../public/snapshot/"+ticker+".json",import.meta.url);
  const {company} = JSON.parse(readFileSync(file,"utf8"));
  const {accession,documentUrl} = company.latest10K;
  const scan = await loadMentions(company.cik,accession,documentUrl.split("/").at(-1));
  index[accession] = scan.scopes;
  await new Promise(resolve=>setTimeout(resolve,400));
}
writeFileSync(new URL("../data/filing-scopes.json",import.meta.url),JSON.stringify(index,null,2)+"\n");
