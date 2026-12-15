// GET /api/mentions?cik=1758057&accession=0001140361-26-011477&doc=ef20067963-10k.htm
// Reads one 10-K document from SEC and returns the contract manufacturers it names, with sentences.
import { ACCESSION_RE, DOC_RE } from "../src/edgar.ts";
import { fail, HttpError, json } from "./_sec.ts";
import { loadMentions } from "./_load.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    const q = new URL(request.url).searchParams;
    const cik = q.get("cik") ?? "";
    const accession = q.get("accession") ?? "";
    const doc = q.get("doc") ?? "";
    if (!/^\d{1,10}$/.test(cik) || !ACCESSION_RE.test(accession) || !DOC_RE.test(doc)) throw new HttpError(400, "Bad filing reference");
    const {url,mentions} = await loadMentions(Number(cik), accession, doc);
    return json({url,mentions});
  } catch (e) {
    return fail(e);
  }
}
