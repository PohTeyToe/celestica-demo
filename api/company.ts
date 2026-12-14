// GET /api/company?ticker=CLS  (or ?cik=1030894)
// Forwards SEC EDGAR's companyfacts and submissions JSON for one company, reduced to the cells a
// brief quotes. No key, no state. SEC blocks browser CORS on these endpoints, hence this route.
import { fail, json } from "./_sec.ts";
import { loadCompany } from "./_load.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    const q = new URL(request.url).searchParams;
    return json(await loadCompany({ ticker: q.get("ticker") ?? "", cik: q.get("cik") ?? "" }));
  } catch (e) {
    return fail(e);
  }
}
