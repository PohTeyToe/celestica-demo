// Refresh with node scripts/issuer-index.ts. A fixed copy lets the local
// editor and MCP recognize the same recipients without sending the greeting.
import { writeFileSync } from "node:fs";
import { secFetch } from "../api/_sec.ts";
import { tickerUrl, type TickerRow } from "../api/_load.ts";

const issuers: Record<string,TickerRow> = await secFetch(tickerUrl);
const pairs = Object.values(issuers).map(({ticker,title})=>[ticker,title]).sort(([a],[b])=>a.localeCompare(b));
writeFileSync(new URL("../data/sec-issuers.json",import.meta.url),JSON.stringify(pairs)+"\n");
