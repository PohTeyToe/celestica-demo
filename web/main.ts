import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
import { buildBrief, draftEmail, fmtMoney, possessive, truthOf, verifyFigure, type Brief, type FigureSpec, type Verdict } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
import { conceptUrl, type LiveCompany, type Mention } from "../src/edgar.ts";
import { EXAMPLES } from "../src/examples.ts";
import type { Fact } from "../src/model.ts";

// ---------- state ----------
type Loaded = { company: LiveCompany; mentions: Mention[] | null; mentionsUrl: string; source: "snapshot" | "live" };
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = matchMedia("(max-width: 860px)");
let current: Loaded | null = null;
let brief: Brief | null = null;
let figures: FigureSpec[] = [];
const verdicts = new Map<string, Verdict>();
let focusId = "";
let paused = reduced;
let hovering = false;
let cursorTimer = 0;
let verifyRun = 0;
let loadSeq = 0;
let mcpSeq = 0;
let staleDraft = false;
let draftEdited = false;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const full = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US")}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- loading ----------
async function getJson(url: string) {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}`);
  return body;
}

async function loadMentions(c: LiveCompany): Promise<{ mentions: Mention[]; url: string }> {
  if (!c.latest10K) return { mentions: [], url: "" };
  const doc = c.latest10K.documentUrl.split("/").at(-1)!;
  const q = new URLSearchParams({ cik: String(c.cik), accession: c.latest10K.accession, doc });
  const r = await getJson(`/api/mentions?${q}`);
  return { mentions: r.mentions, url: r.url };
}

// One load per ticker request. Example tickers paint from the saved copy first, then the live
// copy replaces it. A refresh of the same company keeps the reader's year and draft edits.
async function openTicker(raw: string) {
  const ticker = raw.trim().toUpperCase();
  if (!ticker) return;
  const seq = ++loadSeq;
  const example = EXAMPLES.find((e) => e.ticker === ticker);
  setStatus(example ? "" : `Pulling ${ticker} from SEC EDGAR...`, example ? "" : "busy");
  markChip(ticker);
  // Re-asking for the company on screen skips the saved copy, so the reader's year and edits stay.
  if (example && current?.company.ticker !== ticker) {
    try {
      const snap = await getJson(`/snapshot/${ticker}.json`);
      if (seq !== loadSeq) return;
      show({ company: snap.company, mentions: snap.mentions.mentions, mentionsUrl: snap.mentions.url, source: "snapshot" });
    } catch { /* go straight to live */ }
  } else if (!example) {
    $("sheet").classList.add("is-loading");
  }
  try {
    const company: LiveCompany = await getJson(`/api/company?${example ? `cik=${example.cik}` : `ticker=${encodeURIComponent(ticker)}`}`);
    if (seq !== loadSeq) return;
    if (example) Object.assign(company, exampleOverrides(example));
    const sameCompany = current?.company.cik === company.cik;
    const sameFacts = sameCompany && JSON.stringify(current!.company.facts) === JSON.stringify(company.facts);
    const keep = sameCompany ? { mentions: current!.mentions, mentionsUrl: current!.mentionsUrl } : { mentions: null, mentionsUrl: "" };
    if (sameFacts) {
      current = { ...current!, company, source: "live" };
      $("sheet").classList.remove("is-loading");
      renderEyebrow();
    } else {
      show({ company, ...keep, source: "live" }, sameCompany ? brief?.fiscalYear : undefined, sameCompany);
    }
    setStatus(liveLine(company), "live");
    // The manufacturer scan always runs live, even when the saved copy is on screen.
    loadMentions(company).then((m) => {
      if (seq !== loadSeq || !current || current.company.cik !== company.cik) return;
      current.mentions = m.mentions;
      current.mentionsUrl = m.url;
      renderMentions();
    }).catch((e) => {
      if (seq !== loadSeq || !current || current.company.cik !== company.cik) return;
      // A saved scan of the same document still stands; one of an older 10-K does not.
      if (current.mentions && current.mentionsUrl === company.latest10K?.documentUrl) return;
      current.mentions = null;
      renderMentions(String(e?.message ?? e));
    });
  } catch (e) {
    if (seq !== loadSeq) return;
    $("sheet").classList.remove("is-loading");
    const msg = (e instanceof Error ? e.message : String(e)).replace(/\.$/, "");
    if (current?.source === "snapshot" && current.company.ticker === ticker) {
      setStatus(`Showing the copy saved from EDGAR; the live refresh failed (${msg}).`, "error");
    } else {
      const still = current && current.company.ticker !== ticker ? ` Still showing ${current.company.name}.` : "";
      setStatus(`${msg}.${still}`, "error");
      if (current) markChip(current.company.ticker);
    }
  }
}

function liveLine(c: LiveCompany) {
  const t = new Date(c.fetchedAt);
  return `Live from SEC EDGAR, ${t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function setStatus(text: string, kind: "" | "busy" | "live" | "error") {
  const el = $("ticker-status");
  el.textContent = text;
  el.dataset.kind = kind;
}

function exampleOverrides(e: (typeof EXAMPLES)[number]): Partial<LiveCompany> {
  return { ticker: e.ticker, name: e.name, ...(e.segment ? { segment: e.segment, market: e.segment.label, segmentNote: "our pick" } : {}) };
}

// ---------- render ----------
// keepView: a refresh of the company already on screen (same year, draft edits kept, no bar regrow).
function show(next: Loaded, fy?: number, keepView = false) {
  if (!keepView) draftEdited = false;
  current = next;
  $("sheet").classList.remove("is-loading");
  if (next.source === "snapshot") setStatus("Saved from SEC EDGAR, refreshing live...", "busy");
  ($("ticker-input") as HTMLInputElement).value = next.company.ticker;
  setYear(fy, !keepView, keepView);
  renderMentions();
  const q = new URLSearchParams({ t: next.company.ticker });
  history.replaceState(null, "", `?${q}`);
}

function setYear(fy: number | undefined, growBars: boolean, keepDraft = false) {
  if (!current) return;
  // The receipt may sit inside a row on phones; put it back before the rows are rebuilt.
  const receipt = $("receipt");
  if (receipt.classList.contains("is-inline")) { $("filing-fine").before(receipt); receipt.classList.remove("is-inline"); }
  if (!keepDraft) draftEdited = false;
  brief = buildBrief(current.company, fy);
  figures = [...brief.headline.figures, ...brief.rows.flatMap((r) => [r.main, r.side].filter((x): x is FigureSpec => !!x))];
  verdicts.clear();
  renderSheet();
  renderChart(growBars);
  renderDraft(!draftEdited);
  runVerify();
}

const roleClass = (r: string) => r.replace(/\s+/g, "-");

function chip(f: FigureSpec) {
  return `<button type="button" class="fig is-pending" data-fig="${f.id}" aria-label="${esc(f.label)} ${esc(f.text)}, show its filing cell">${esc(f.text)}</button>`;
}

function renderEyebrow() {
  if (!current) return;
  const c = current.company;
  $("eyebrow").innerHTML = `<span>${esc(c.ticker)}</span><span title="SEC industry code ${esc(c.sic)}">${esc(c.sicDescription || "No SEC industry code")}</span><span class="seg-tag">${esc(c.segment.label)}<small>${esc(c.segmentNote ?? "")}</small></span>`;
}

function renderSheet() {
  if (!current || !brief) return;
  const filing = brief.filing;
  renderEyebrow();
  // Headline: chips replace each figure's printed text, in order.
  let html = "";
  let rest = brief.headline.text;
  for (const f of brief.headline.figures) {
    const i = rest.indexOf(f.text);
    html += esc(rest.slice(0, i)) + chip(f);
    rest = rest.slice(i + f.text.length);
  }
  $("headline").innerHTML = html + esc(rest);
  $("src").innerHTML = filing
    ? `From the FY${brief.fiscalYear} ${esc(filing.form)}, filed ${esc(filing.filed)}. <a href="${esc(filing.documentUrl)}" target="_blank" rel="noopener">Open filing</a> <span class="hint">Tap any number for its cell.</span>`
    : "";
  $("rows").innerHTML = brief.rows.map((r) => {
    if (!r.main && !r.side) return `<div class="row is-missing"><dt>${esc(r.label)}</dt><dd><span class="na">not tagged in this filing</span></dd></div>`;
    return `<div class="row"><dt>${esc(r.label)}</dt><dd>${r.main ? `<span class="main">${chip(r.main)}${r.mainNote ? ` <span class="main-note">${esc(r.mainNote)}</span>` : ""}</span>` : `<span class="na">not tagged</span>`}${r.side ? `<span class="side">${chip(r.side)} <span class="side-label">${esc(r.sideLabel ?? "")}</span></span>` : ""}</dd></div>`;
  }).join("");
}

function renderChart(grow: boolean) {
  if (!current || !brief) return;
  const svg = $("chart") as unknown as SVGSVGElement;
  const c = current.company;
  const years = brief.years;
  const revs = years.map((y) => c.facts.find((f) => f.metric === "revenue" && f.fiscalYear === y)!);
  const max = Math.max(...revs.map((f) => Math.abs(f.value)));
  const W = 600, top = 26, base = 176;
  const slot = W / Math.max(years.length, 1);
  const bw = Math.min(64, slot * 0.56);
  svg.innerHTML = revs.map((f, i) => {
    const h = Math.max(2, ((base - top) * Math.abs(f.value)) / max);
    const x = slot * i + (slot - bw) / 2;
    return `<g class="bar${f.fiscalYear === brief!.fiscalYear ? " is-sel" : ""}" data-fy="${f.fiscalYear}" style="--i:${i}">
      <rect x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="2"></rect>
      <text class="bar-v" x="${x + bw / 2}" y="${base - h - 8}">${esc(shortMoney(f.value))}</text>
    </g>`;
  }).join("");
  svg.classList.toggle("grow", grow && !reduced);
  if (grow && !reduced) requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.remove("grow")));
  const range = $("year") as HTMLInputElement;
  range.max = String(years.length - 1);
  range.value = String(years.indexOf(brief.fiscalYear));
  range.disabled = years.length < 2;
  range.setAttribute("aria-valuetext", `FY${brief.fiscalYear}`);
  $("year-ticks").innerHTML = years.map((y) => `<button type="button" data-fy="${y}" class="${y === brief!.fiscalYear ? "is-sel" : ""}" aria-label="Fiscal ${y}">FY${String(y).slice(2)}</button>`).join("");
  const span = years.length < 6 ? ` ${c.name} has ${years.length} year${years.length === 1 ? "" : "s"} of US GAAP 10-K data at SEC; earlier years filed another way are left out.` : "";
  $("filing-fine").textContent = years.length < 2
    ? `Revenue from its 10-K.${span}`
    : `Revenue by fiscal year, each from its own 10-K. Drag to rebuild the brief for any year.${span}`;
}

function shortMoney(v: number) {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : `${Math.round(a / 1e6)}M`;
  return `${v < 0 ? "-" : ""}$${s}`;
}

// ---------- verification animation ----------
async function runVerify() {
  const run = ++verifyRun;
  stopCursor();
  const els = () => [...document.querySelectorAll<HTMLButtonElement>(".fig[data-fig]")];
  const step = reduced ? 0 : Math.max(55, Math.min(110, 1400 / figures.length));
  for (const f of figures) {
    if (run !== verifyRun) return;
    const v = verifyFigure(f);
    verdicts.set(f.id, v);
    for (const el of els().filter((e) => e.dataset.fig === f.id)) {
      el.classList.remove("is-pending");
      el.classList.add(`is-${v.status}`);
    }
    if (!reduced) {
      focus(f.id, false);
      await sleep(step);
    }
  }
  if (run !== verifyRun) return;
  focus(figures[0]?.id ?? "", false);
  startCursor();
}

function startCursor() {
  stopCursor();
  if (paused || reduced) return;
  cursorTimer = window.setInterval(() => {
    if (hovering || !figures.length) return;
    const i = figures.findIndex((f) => f.id === focusId);
    focus(figures[(i + 1) % figures.length].id, false);
  }, 2600);
}
function stopCursor() {
  clearInterval(cursorTimer);
}

function focus(id: string, fromUser: boolean) {
  focusId = id;
  document.querySelectorAll(".fig.is-focus").forEach((e) => e.classList.remove("is-focus"));
  const f = figures.find((x) => x.id === id);
  if (!f) { $("receipt").innerHTML = ""; return; }
  const els = document.querySelectorAll<HTMLElement>(`.fig[data-fig="${id}"]`);
  els.forEach((e) => e.classList.add("is-focus"));
  const years = new Set(f.sources.map((s) => s.fiscalYear));
  document.querySelectorAll<SVGGElement>("#chart .bar").forEach((g) => g.classList.toggle("is-lit", years.has(Number(g.dataset.fy))));
  renderReceipt(f);
  // On a phone the receipt moves under the row that was tapped.
  const receipt = $("receipt");
  const host = narrow.matches && fromUser ? els[0]?.closest(".row") : null;
  if (host) {
    host.after(receipt);
    receipt.classList.add("is-inline");
  } else if (receipt.classList.contains("is-inline")) {
    $("filing-fine").before(receipt);
    receipt.classList.remove("is-inline");
  }
}

function renderReceipt(f: FigureSpec) {
  if (!current) return;
  const c = current.company;
  const v = verdicts.get(f.id) ?? verifyFigure(f);
  const truth = truthOf(f);
  const [a, b] = f.sources;
  const formula = f.formula === "value"
    ? `the cell itself`
    : f.formula === "change"
      ? `(FY${a.fiscalYear} - FY${b.fiscalYear}) / FY${b.fiscalYear} = ${truth?.toFixed(3)}%`
      : `${short(a)} / ${short(b)} = ${truth?.toFixed(3)}%`;
  const verdict = v.status === "verified" ? "matches its cells" : v.status === "wrong" ? "does not match" : "can't check";
  $("receipt").innerHTML = `
    <p class="r-top"><span class="r-label">${esc(f.label)}</span><span class="r-verdict is-${v.status}">${verdict}</span></p>
    <p class="r-printed"><span class="r-num">${esc(f.text)}</span><span class="r-eq">${esc(formula)}</span></p>
    <ul class="r-cells">${f.sources.map((s) => cellLine(c, s)).join("")}</ul>`;
}

const short = (s: Fact) => (s.metric === "revenue" ? "revenue" : s.metric.replace("_", " "));

function cellLine(c: LiveCompany, s: Fact) {
  const filing = c.filings.find((x) => x.accession === s.accession);
  return `<li><span class="c-fy">FY${s.fiscalYear}</span><code class="c-tag" title="${esc(s.tag)}">${esc(s.tag.replace("us-gaap:", ""))}</code><span class="c-val">${full(s.value)}</span>
    <span class="c-links"><a href="${esc(conceptUrl(c.cik, s.tag))}" target="_blank" rel="noopener" title="SEC's history for this tag; the cell is the row with this accession">tag at SEC</a><a href="${esc(filing?.indexUrl ?? "#")}" target="_blank" rel="noopener">10-K ${esc(s.accession)}${filing?.filed ? `, filed ${esc(filing.filed)}` : ""}</a></span></li>`;
}

// ---------- manufacturers ----------
function renderMentions(error?: string) {
  const list = $("named-list");
  if (!current) return;
  if (error) { list.innerHTML = `<li class="m-empty">Couldn't read the 10-K text: ${esc(error)}</li>`; return; }
  if (!current.mentions) { list.innerHTML = `<li class="m-empty is-busy">Reading the latest 10-K...</li>`; return; }
  const ms = current.mentions;
  if (!ms.length) { list.innerHTML = `<li class="m-empty">None of the 14 contract manufacturers we look for appear in ${esc(possessive(current.company.name))} latest 10-K.</li>`; return; }
  // Names that share their best sentence (a competitor list) show as one line.
  const groups: { names: string[]; m: Mention; count: number }[] = [];
  for (const m of ms) {
    const g = groups.find((x) => x.m.sentences[0].text === m.sentences[0].text);
    if (g) { g.names.push(m.name); g.count += m.count; } else groups.push({ names: [m.name], m, count: m.count });
  }
  const re = new RegExp(`\\b(${ms.map((m) => m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}|Hon Hai)\\b`, "g");
  list.innerHTML = groups.map((g, i) => `
    <li class="m role-${roleClass(g.m.role)}">
      <button type="button" class="m-head" aria-expanded="${i === 0}" aria-controls="m-${i}">
        <span class="m-names">${g.names.map(esc).join(", ")}</span><span class="m-role">${esc(g.m.role)}</span>
      </button>
      <div class="m-body" id="m-${i}" ${i === 0 ? "" : "hidden"}>
        ${g.m.sentences.map((s) => `<blockquote>${esc(s.text).replace(re, "<mark>$1</mark>")}</blockquote>`).join("")}
        <p class="fine">${g.names.length > 1 ? "Same sentence names all of these." : `${esc(g.names[0])} appears ${g.count} time${g.count === 1 ? "" : "s"}; ${g.m.sentences.length} shown.`} <a href="${esc(current!.mentionsUrl)}" target="_blank" rel="noopener">Open the 10-K</a></p>
      </div>
    </li>`).join("");
}

// ---------- draft checker ----------
function renderDraft(reset: boolean) {
  if (!current || !brief) return;
  const c = current.company;
  const fy = brief.fiscalYear;
  const hasPrev = brief.years.includes(fy - 1);
  $("draft-lede").textContent = `Edit a number in this email, or paste your own. Each number is checked against ${possessive(c.name)} cells for the metric and fiscal year its own sentence names.`;
  $("draft-fresh").textContent = `Written from the FY${fy} 10-K`;
  $("draft-stale").textContent = `Written from last year's 10-K`;
  ($("draft-stale") as HTMLButtonElement).disabled = !hasPrev;
  if (!hasPrev) staleDraft = false;
  $("draft-fresh").setAttribute("aria-pressed", String(!staleDraft));
  $("draft-stale").setAttribute("aria-pressed", String(staleDraft));
  $("draft-fine").textContent = staleDraft
    ? `Simulated: FY${fy - 1} numbers under an FY${fy} label. Every memory-only draft in the December test was a year behind like this.`
    : `The draft is written by code from the cells, so it starts all green. Change a number to see it fail.`;
  if (reset) ($("draft-text") as HTMLTextAreaElement).value = draftEmail(c, fy, staleDraft);
  runDraftCheck();
}

function runDraftCheck() {
  if (!current) return;
  const text = ($("draft-text") as HTMLTextAreaElement).value;
  const report = checkDraft(text, current.company);
  let out = "";
  let at = 0;
  for (const f of report.figures) {
    out += esc(text.slice(at, f.start));
    const cls = f.status === "verified" ? "ok" : f.status === "wrong" ? "bad" : "na";
    const tip = f.status === "verified" ? `matches ${f.matched}` : f.status === "wrong" ? `filing says ${f.expected}` : `can't check: ${f.note}`;
    out += `<mark class="${cls}" title="${esc(tip)}">${esc(text.slice(f.start, f.end))}</mark>`;
    if (f.status === "wrong" && f.expected) out += `<span class="fix">filing: ${esc(fixLabel(f.expected))}</span>`;
    at = f.end;
  }
  out += esc(text.slice(at));
  $("draft-out").innerHTML = out;
  const s = report.summary;
  $("draft-count").innerHTML = `<span class="ok">${s.verified} match</span> <span class="bad">${s.wrong} wrong</span> <span class="na">${s.unsupported} can't check</span>`;
}

// "FY2025 Revenue $12,390.9M" -> "$12.39B (FY2025 revenue)"
function fixLabel(expected: string) {
  return expected.split("; ").map((e) => {
    const m = e.match(/^(FY\d{4}) (.+?) (-?)\$([\d,.]+)M$/);
    if (m) {
      const name = m[2].replace(/^[A-Z][a-z]/, (x) => x.toLowerCase()).replace(/income \(loss\)/i, m[3] ? "loss" : "income");
      return `${fmtMoney(Number(m[3] + m[4].replace(/,/g, "")) * 1e6)} (${m[1]} ${name})`;
    }
    const p = e.match(/^(FY\d{4}) (.+?) ([-+]?[\d.]+%)$/);
    return p ? `${p[3]} (${p[1]} ${p[2].replace(/^[A-Z][a-z]/, (x) => x.toLowerCase())})` : e;
  }).join("; ");
}

// ---------- MCP ----------
async function runMcp() {
  if (!current) return;
  const out = $("mcp-out");
  const seq = ++mcpSeq;
  const ticker = current.company.ticker;
  out.textContent = "Calling check_draft...";
  const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_draft", arguments: { ticker, text: ($("draft-text") as HTMLTextAreaElement).value } } };
  try {
    const res = await fetch("/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify(body) });
    const raw = await res.text();
    const line = raw.trim().startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data: "))?.slice(6) ?? "";
    const msg = JSON.parse(line);
    const payload = msg.result?.content?.[0]?.text ?? JSON.stringify(msg.error ?? msg, null, 2);
    if (seq !== mcpSeq) return;
    out.textContent = `POST /api/mcp  tools/call check_draft  ticker=${ticker}\n\n${payload}`;
  } catch (e) {
    if (seq !== mcpSeq) return;
    out.textContent = `The call failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}

// ---------- December test ----------
async function renderDecember() {
  try {
    const d = await getJson("/experiment.json");
    const t = d.totals;
    $("dec-lede").textContent = `On ${d.ranAt}, Claude (${d.model}) wrote a brief on each of four companies twice: once from memory, once through an MCP server over saved filings. From memory, ${t.v1.verified} of ${t.v1.figures} figures matched the filings. Through the tools, ${t.v2.verified} of ${t.v2.figures} did.`;
    const rows = d.companies.map((c: any) => {
      const v1 = c.briefs.v1.report.summary, v2 = c.briefs.v2.report.summary;
      const miss = c.briefs.v1.report.figures.filter((f: any) => f.status === "wrong" && f.offByPercent !== undefined).sort((a: any, b: any) => Math.abs(b.offByPercent) - Math.abs(a.offByPercent))[0];
      return `<tr><th scope="row">${esc(c.name)}</th><td>${v1.verified} of ${v1.figures}</td><td>${v2.verified} of ${v2.figures}</td><td>FY${c.briefs.v1.latestYearQuoted} / FY${c.latestFiscalYear}</td><td class="miss">${miss ? `${esc(miss.raw)}, filing ${esc(fixLabel(miss.expected))}` : "none"}</td></tr>`;
    }).join("");
    $("dec-table").innerHTML = `<thead><tr><th scope="col">Company</th><th scope="col">From memory</th><th scope="col">Through MCP tools</th><th scope="col">Latest year quoted / on file</th><th scope="col">Biggest memory miss</th></tr></thead><tbody>${rows}</tbody>`;
    // The miss the number check can't see: a memory draft describing a loss in words.
    const mrcy = d.companies.find((c: any) => c.ticker === "MRCY");
    const loss = (await getJson("/snapshot/MRCY.json").catch(() => null))?.company.facts.find((f: any) => f.metric === "operating_income" && f.fiscalYear === 2025);
    const miss = mrcy && loss && loss.value < 0 && JSON.stringify(mrcy.briefs.v1).includes("modestly positive")
      ? `The check reads numbers only: Mercury's memory draft called FY2025 operating income "modestly positive", the 10-K shows a ${fmtMoney(-loss.value)} loss, and with no number in that line nothing flagged it.`
      : "";
    const text = d.companies.flatMap((c: any) => c.briefs.v2.report.figures.filter((f: any) => f.matched?.startsWith("10-K")).map(() => 1)).length;
    $("dec-fine").innerHTML = `One run per draft, four companies: a demo, not a benchmark. ${text} of the tool-backed matches are counts found in the 10-K text rather than an XBRL cell. ${miss} The MCP server is <a href="https://github.com/PohTeyToe/celestica-demo/blob/main/src/server.ts">src/server.ts</a>; every draft and tool call is in <a href="https://github.com/PohTeyToe/celestica-demo/tree/main/runs">runs/</a>. <a href="/account-table.csv" download>Account table (CSV, opens in Google Sheets)</a>.`;
  } catch {
    $("dec").hidden = true;
  }
}

// ---------- wiring ----------
function markChip(ticker: string) {
  document.querySelectorAll<HTMLButtonElement>("#chips button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === ticker)));
}

function init() {
  $("chips").innerHTML = EXAMPLES.map((e) => `<button type="button" data-t="${e.ticker}" aria-pressed="false"><b>${e.ticker}</b><span>${esc(e.why)}</span></button>`).join("");
  $("chips").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-t]");
    if (b) openTicker(b.dataset.t!);
  });
  $("ticker-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    openTicker(($("ticker-input") as HTMLInputElement).value);
  });
  $("year").addEventListener("input", (ev) => {
    if (!brief) return;
    const fy = brief.years[Number((ev.target as HTMLInputElement).value)];
    if (fy !== brief.fiscalYear) setYear(fy, false);
  });
  $("year-ticks").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-fy]");
    if (b && brief && Number(b.dataset.fy) !== brief.fiscalYear) setYear(Number(b.dataset.fy), false);
  });
  $("chart").addEventListener("click", (ev) => {
    const g = (ev.target as Element).closest<SVGGElement>(".bar");
    if (g && brief && Number(g.dataset.fy) !== brief.fiscalYear) setYear(Number(g.dataset.fy), false);
  });
  const stage = document.querySelector(".stage")!;
  stage.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>(".fig[data-fig]");
    if (b) { focus(b.dataset.fig!, true); setPaused(true); }
  });
  stage.addEventListener("mouseover", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>(".fig[data-fig]");
    if (b && !narrow.matches) { hovering = true; focus(b.dataset.fig!, true); }
  });
  stage.addEventListener("mouseout", (ev) => {
    if ((ev.target as HTMLElement).closest(".fig[data-fig]")) hovering = false;
  });
  $("pause").addEventListener("click", () => setPaused(!paused));
  $("named-list").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>(".m-head");
    if (!b) return;
    const open = b.getAttribute("aria-expanded") === "true";
    b.setAttribute("aria-expanded", String(!open));
    $(b.getAttribute("aria-controls")!).hidden = open;
  });
  $("draft-fresh").addEventListener("click", () => { staleDraft = false; draftEdited = false; renderDraft(true); });
  $("draft-stale").addEventListener("click", () => { staleDraft = true; draftEdited = false; renderDraft(true); });
  $("draft-text").addEventListener("input", () => { draftEdited = true; runDraftCheck(); });
  $("mcp-run").addEventListener("click", runMcp);
  $("mcp-cmd").textContent = `claude mcp add --transport http account-brief ${location.origin}/api/mcp`;
  setPaused(paused);

  const q = new URLSearchParams(location.search);
  openTicker(q.get("t") ?? "CLS");
  renderDecember();
}

function setPaused(p: boolean) {
  paused = p;
  const b = $("pause");
  b.setAttribute("aria-pressed", String(p));
  b.textContent = p ? "Play" : "Pause";
  if (p) stopCursor(); else startCursor();
}

init();
