// Shared by the API routes: fetch from SEC with the generic User-Agent, small in-memory cache.
import { SEC_USER_AGENT } from "../src/edgar.ts";

// Small cache and in-flight sharing, so repeat requests within an hour reuse SEC's answer. Bounded by
// entries and by total bytes; 10-K text is never cached here (the mentions route caches its result).
// At most four SEC requests run at once; the rest wait their turn.
const cache = new Map<string, { at: number; body: unknown; bytes: number }>();
const inflight = new Map<string, Promise<unknown>>();
const TTL = 60 * 60 * 1000;
const MAX_ENTRIES = 40;
const MAX_CACHE_BYTES = 200_000_000;
const MAX_BYTES = 40_000_000; // the largest 10-K documents run to ~20 MB
const TIMEOUT_MS = 15_000;
const MAX_PARALLEL = 4;
let running = 0;
const queue: (() => void)[] = [];

async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((go) => queue.push(go));
  running++;
  try { return await work(); } finally { running--; queue.shift()?.(); }
}

// Reads the body but stops (and cancels the download) the moment it passes the cap.
async function readCapped(res: Response): Promise<string> {
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) { await res.body?.cancel(); throw new HttpError(413, "That filing is too large to read here"); }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let size = 0, out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new HttpError(413, "That filing is too large to read here"); }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

function remember(url: string, body: unknown, bytes: number) {
  cache.set(url, { at: Date.now(), body, bytes });
  let total = [...cache.values()].reduce((n, e) => n + e.bytes, 0);
  while (cache.size > MAX_ENTRIES || total > MAX_CACHE_BYTES) {
    const [oldest, e] = cache.entries().next().value!;
    cache.delete(oldest);
    total -= e.bytes;
  }
}

export async function secFetch(url: string, as: "json" | "text" = "json"): Promise<any> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.body;
  const key = `${as} ${url}`;
  if (inflight.has(key)) return inflight.get(key);
  const p = slot(async () => {
    const res = await fetch(url, { headers: { "User-Agent": SEC_USER_AGENT, "Accept-Encoding": "gzip, deflate" }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      .catch((e) => { throw new HttpError(504, e?.name === "TimeoutError" ? "SEC took too long to answer" : "Couldn't reach SEC"); });
    if (!res.ok) { await res.body?.cancel(); throw new HttpError(res.status === 404 ? 404 : 502, `SEC answered ${res.status}`); }
    const raw = await readCapped(res);
    if (as === "text") return raw;
    const body = JSON.parse(raw);
    remember(url, body, raw.length);
    return body;
  });
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, s-maxage=3600" : "no-store",
    },
  });
}

export function fail(e: unknown): Response {
  const status = e instanceof HttpError ? e.status : 502;
  const message = e instanceof Error ? e.message : "Something failed upstream";
  return json({ error: message }, status);
}
