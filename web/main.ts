import "@fontsource-variable/archivo/standard.css";
import "./style.css";
import { buildBrief, cell, draftEmail, fmtMoney, verifyFigure, type Brief, type FigureSpec } from "../src/brief.ts";
import { checkDraft, MAX_DRAFT, summaryText, type DraftReport } from "../src/draft-check.ts";
import { TICKER_RE, type LiveCompany, type Mention } from "../src/edgar.ts";
import { EXAMPLES } from "../src/examples.ts";
import { $, esc, link, openDetail, read, receipt } from "./ui.ts";
import { replay } from "./trial.ts";

type Scan = { url: string; mentions: Mention[] };
type Snapshot = { company: LiveCompany; mentions: Scan };
// Only a fully checked match is green. Keep every difference prominent.
const rowStyle = ({status,unread}: {status:string; unread?:string[]}) =>
  status === "same" && unread?.length ? "unread" : status;
const account = $<HTMLSelectElement>("account");
const input = $<HTMLInputElement>("ticker-input");
const year = $<HTMLInputElement>("year");
const draft = $<HTMLTextAreaElement>("draft-text");
const send = $<HTMLButtonElement>("send");
const stale = $<HTMLButtonElement>("stale");
const response = $("response");
let company: LiveCompany | undefined;
let brief: Brief;
let loadId = 0;
let toolId = 0;
let mode: "excerpt" | "fresh" | "stale" | "custom" = "fresh";
const excerpts = new Map<string,string>();
draft.maxLength = MAX_DRAFT;
let scan: Scan | undefined;
let picked: string | undefined;
let supplierId = 0;
const customDrafts = new Map<number, string>();

function display(c: LiveCompany, saved?: Scan) {
  const same = c.cik === company?.cik;
  const unchanged = same && JSON.stringify(company?.facts) === JSON.stringify(c.facts);
  if (!same) {
    picked = "LAZR";
    mode = customDrafts.has(c.cik) ? "custom" : ["CLS","MRCY"].includes(c.ticker) ? "excerpt" : "fresh";
    draft.value = customDrafts.get(c.cik) ?? "";
    scan = saved;
  }
  if (scan && scan.url !== c.latest10K?.documentUrl) scan = undefined;
  company = c;
  account.querySelector("option[data-custom]")?.remove();
  if (!EXAMPLES.some(e => e.ticker === c.ticker)) {
    const option = new Option(c.name, c.ticker);
    option.dataset.custom = "";
    account.add(option,0);
  }
  account.value = c.ticker;
  $("market").textContent = `${c.segment.label} · ${c.segmentNote}`;
  $("account-name").textContent = c.name;

  send.textContent = `Run check_draft · ${c.ticker}`;
  history.replaceState(null, "", `?t=${encodeURIComponent(c.ticker)}${location.hash}`);
  if (!unchanged) renderYear(c, same ? brief.fiscalYear : undefined);
  suppliers(c);
}

async function load(raw: string) {
  const ticker = raw.trim().toUpperCase();
  const id = ++loadId;
  const example = EXAMPLES.find(e => e.ticker === ticker);
  const status = $("ticker-status");
  status.textContent = `Looking up ${ticker} at the SEC…`;
  if (example && company?.ticker !== ticker) {
    const cached = await read<Snapshot>(`/snapshot/${ticker}.json`).catch(() => null);
    if (id !== loadId) return;
    if (cached) {
      display(cached.company, cached.mentions);
      status.textContent = "Saved SEC filing · Checking for updates…";
    }
  }
  try {
    const c = await read<LiveCompany>(`/api/company?${example ? "cik="+example.cik : "ticker="+encodeURIComponent(ticker)}`);
    if (id !== loadId) return;
    display(c);
    status.textContent = `SEC EDGAR · ${c.ticker} · ${new Date(c.fetchedAt).toLocaleDateString()}`;
    if (!c.latest10K) return;
    const query = new URLSearchParams({ cik: String(c.cik), accession: c.latest10K.accession, doc: c.latest10K.documentUrl.split("/").at(-1)! });
    try {
      const live = await read<Scan>(`/api/mentions?${query}`);
      if (id !== loadId) return;
      scan = live;
      suppliers(c);
    } catch {
      if (id === loadId && !scan) suppliers(c,"Couldn't read the filing text.");
    }
  } catch (e) {
    if (id !== loadId) return;
    const fallback = company?.ticker === ticker ? "Showing saved figures." : company ? `Still showing ${company.name}.` : "Choose another company.";
    status.textContent = `${e instanceof Error ? e.message : "Lookup failed"}. ${fallback}`;
    account.value = company?.ticker ?? "";
  }
}

function renderYear(c: LiveCompany, fy?: number) {
  brief = buildBrief(c, fy);
  const { fiscalYear, years, filing, rows } = brief;
  const revs = years.map(y => cell(c, "revenue", y)!);
  const max = Math.max(1,...revs.map(f => Math.abs(f.value)));
  year.max = String(years.length - 1);
  year.value = String(years.indexOf(fiscalYear));
  year.disabled = years.length < 2;
  year.setAttribute("aria-valuetext", `FY${fiscalYear}`);
  $("chart").innerHTML = revs.map(f =>
    `<button data-year="${f.fiscalYear}" aria-pressed="${fiscalYear === f.fiscalYear}">
      <span style="height:${Math.abs(f.value)/max * 72}%"><b>${fmtMoney(f.value)}</b></span>${f.fiscalYear}</button>`).join("");
  $("filing").innerHTML = filing ? link(filing.documentUrl,`FY${fiscalYear} annual report`) + " · Drag to change year" : "";
  $("selected-year").textContent = `${c.ticker} · FY${fiscalYear}`;
  function chip(f: FigureSpec) {
    const status = verifyFigure(f).status;
    return `<button class="figure ${status}" data-id="${f.id}" aria-label="${esc(f.label)} ${esc(f.text)}, ${status}, show source">${esc(f.text)}</button>`;
  }
  $("rows").innerHTML = rows.map(r =>
    `<div><dt>${esc(r.label)}</dt><dd>${r.main ? chip(r.main) : "Unavailable"}${r.mainNote ? ` <small>${esc(r.mainNote)}</small>` : ""}</dd>
      <dd>${r.side ? chip(r.side) + ` <small>${esc(r.sideLabel ?? "")}</small>` : ""}</dd></div>`).join("");
  $("rows").onclick = e => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button) return;
    const f = rows.flatMap(r => [r.main, r.side]).find(f => f?.id === button.dataset.id);
    if (f) openDetail(c.name, receipt(c,f));
  };
  stale.disabled = !years.includes(fiscalYear - 1);
  if (mode === "stale" && stale.disabled) mode = "fresh";
  if (mode === "excerpt") draft.value = excerpts.get(c.ticker) ?? "";
  else if (mode !== "custom") draft.value = draftEmail(c, fiscalYear, mode === "stale");
  check();
}

function nearbyBlock(notes: DraftReport["nearby"]) {
  if (!notes.length) return "";
  const quotes = [...new Set(notes.map(n=>n.text))];
  const lines = (words:string[]) => '<div class="passages">'+words.map(s=>'<div>"'+esc(s)+'"</div>').join("")+'</div>';
  const more = quotes.length > 3 ? `<details><summary><span>Show all</span><span>Show less</span></summary>
    ${lines(quotes.slice(3))}</details>` : "";
  return `<div class="nearby"><strong>Not read</strong>${lines(quotes.slice(0,3))}${more}</div>`;
}

// A quoted sentence can contain No cell amounts. Preserve their marks
// inside the underline so row selection still finds the right occurrence.
function highlighted(text: string, {figures,nearby}: DraftReport) {
  let at = 0, index = 0;
  function through(end:number) {
    let html = "";
    while (index < figures.length && figures[index].end <= end) {
      const f = figures[index++];
      html += esc(text.slice(at,f.start)) + `<mark class="${rowStyle(f)}">${esc(f.raw)}</mark>`;
      at = f.end;
    }
    html += esc(text.slice(at,end));
    at = end;
    return html;
  }
  let html = "";
  for (const {offset,text:quote} of nearby) {
    html += through(offset)+"<u>"+through(offset+quote.length)+"</u>";
  }
  return html+through(text.length)+"\n";
}

function check() {
  toolId++;
  response.hidden = true;
  response.replaceChildren();
  send.disabled = !draft.value.trim() || !company;
  if (!company) return;
  const fy = brief.fiscalYear;
  $("fresh").textContent = `Mock FY${fy}`;
  $("excerpt").textContent = company.ticker === "CLS" ? "Sample email" : "Brief above";
  $("excerpt").hidden = !excerpts.has(company.ticker);
  $("custom").hidden = !customDrafts.has(company.cik);
  for (const id of ["excerpt", "fresh", "stale", "custom"]) $(id).setAttribute("aria-pressed", String(mode === id));
  $("draft-note").textContent = mode === "stale"
    ? `Mock mix-up · FY${fy-1} figures under an FY${fy} label.`
    : "Tap a result to select the number.";
  let result;
  try {
    result = checkDraft(draft.value,company);
  } catch {
    // Rows and highlights are valid only for the exact text just checked.
    $("checking").textContent = "";
    $("review").textContent = "I couldn’t read this draft.";
    $("highlights").textContent = draft.value + "\n";
    send.disabled = true;
    syncHighlights();
    return;
  }
  const { summary, figures } = result;
  $("checking").textContent = (summary.same + summary.different) + " compared";
  $("review").innerHTML = `
    <div class="counts">${summaryText(summary)}</div>
    ${nearbyBlock(result.nearby)}
    <ul>${figures.map((f,i) => `<li><button class="${rowStyle(f)}" data-index="${i}" data-start="${f.start}" data-end="${f.end}">
      <b>${esc(f.raw)}</b><span>${esc(f.description)}</span></button></li>`).join("")}</ul>`;
  $("highlights").innerHTML = highlighted(draft.value,result);
  syncHighlights();
}

function syncHighlights() {
  const layer = $("highlights");
  layer.style.width = draft.clientWidth + "px";
  layer.scrollTop = draft.scrollTop;
  layer.scrollLeft = draft.scrollLeft;
}
// Start with an actual Celestica mention. Keep the live account available without replacing a draft.
async function suppliers(active: LiveCompany, error?: string) {
  const request = ++supplierId;
  const choices = [active, ...EXAMPLES.filter(e => ["LAZR", "ANET", "ENPH", "CLS"].includes(e.ticker) && e.ticker !== active.ticker)];
  const selected = picked ?? active.ticker;
  $("scan-note").textContent = `A mention doesn’t prove a partnership.`;
  $("picks").innerHTML = choices.map(e =>
    `<button data-company="${esc(e.ticker)}" aria-pressed="${e.ticker === selected}">${esc(e.name)}</button>`).join("");
  $("picks").onclick = ev => {
    const button = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button) return;
    picked = button.dataset.company;
    suppliers(active, error);
  };
  if (selected === active.ticker) return showScan(active,scan,false,error);
  const saved = await read<Snapshot>(`/snapshot/${selected}.json`).catch(() => undefined);
  if (request !== supplierId) return;
  if (saved) showScan(saved.company,saved.mentions,true);
  else {
    $("folder-tab").textContent = selected;
    $("names").replaceChildren();
    $("passage").textContent = "Couldn’t read the saved filing.";
  }
}

function showScan(c: LiveCompany, scan: Scan | undefined, saved: boolean, error?: string) {
  $("luminar-note").hidden = c.ticker !== "LAZR";
  $("folder-tab").textContent = c.name + " · 10-K";
  const names = $("names");
  const passage = $("passage");
  names.replaceChildren();
  if (!scan || !scan.mentions.length) {
    passage.textContent = error ?? (scan ? `No names on our list found in the latest ${c.name} filing.` : c.latest10K ? "Reading the filing…" : "No annual report available.");
    if (scan) {
      passage.innerHTML += `<p>${link(scan.url,c.name+" filing")}</p>
        <button class="text" id="try-luminar">Find Celestica in Luminar’s filing →</button>`;
      $("try-luminar").onclick = () => $("picks").querySelector<HTMLButtonElement>('[data-company="LAZR"]')?.click();
    }
    return;
  }
  const url = scan.url;
  for (const m of scan.mentions) {
    const b = document.createElement("button");
    b.textContent = m.name;
    b.onclick = () => {
      names.querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === b)));
      const quote = (s: Mention["sentences"][number]) =>
        `<p class="fine">${esc(s.role)} · keyword tag</p><blockquote>${esc(s.text.replaceAll("—",", ")).replaceAll(esc(m.name),`<mark>${esc(m.name)}</mark>`).replaceAll("Hon Hai", m.name === "Foxconn" ? "<mark>Hon Hai</mark>" : "Hon Hai")}</blockquote>`;
      passage.innerHTML = `${quote(m.sentences[0])}
        ${m.sentences.length > 1 ? `<details><summary>More excerpts</summary>${m.sentences.slice(1).map(quote).join("")}</details>` : ""}
        ${link(url, c.name+" filing")} ${saved ? " · Saved excerpt" : ""}
        <p class="question">${m.role === "relationship change" ? "Who handles assembly today?" : m.role === "supply chain" ? "Which steps need a second supplier?" : "What stays in-house?"}</p>`;
    };
    names.append(b);
  }
  const buttons = [...names.querySelectorAll("button")];
  const focus = c.ticker === "LAZR" && buttons.find(b => b.textContent === "Celestica");
  (focus || buttons[0]).click();
}

async function runTool() {
  if (!company) return;
  const id = ++toolId;
  response.hidden = false;
  response.textContent = "Checking…";
  const body = {jsonrpc: "2.0", id, method: "tools/call", params: {name: "check_draft", arguments: {ticker: company.ticker, text: draft.value}}};
  try {
    const res = await fetch("/api/mcp", {
      method: "POST", headers: {"content-type":"application/json",accept:"application/json, text/event-stream","mcp-protocol-version":"2025-06-18"},
      body: JSON.stringify(body)
    });
    const raw = await res.text();
    const line = raw.trim().startsWith("{") ? raw : raw.split("\n").find(l => l.startsWith("data: "))?.slice(6) ?? "";
    const msg = JSON.parse(line);
    if (id !== toolId) return;
    const reply = msg.result?.content?.[0]?.text;
    if (msg.error || msg.result?.isError || !reply) {
      response.textContent = reply || msg.error?.message || "No response.";
      return;
    }
    const { summary, numbers } = JSON.parse(reply);
    response.innerHTML = `<p>${summary.same + summary.different} compared · ${summaryText(summary)}</p>
      <ul>${numbers.map((n: {written: string; description: string; status: string; unread?: string[]}) =>
        `<li class="${esc(rowStyle(n))}">${esc(n.written)} · ${esc(n.description)}</li>`).join("")}</ul>
      <details><summary>Full response</summary><pre></pre></details>`;
    // A response is shown only for the current draft. Reuse the editor
    // block without adding presentation fields to the HTTP tool.
    const block = $("review").querySelector(".nearby");
    if (block) response.querySelector("p")!.after(block.cloneNode(true));
    response.querySelector("pre")!.textContent = reply;
  } catch {
    if (id === toolId) response.textContent = "No tool response. Try again.";
  }
}

function start() {
  replay((ticker, text, activate) => {
    if (text) excerpts.set(ticker, text);
    if (activate && company?.ticker !== ticker) {
      load(ticker);
    } else if (company?.ticker === ticker) {
      if (mode === "excerpt") draft.value = text;
      check();
    }
  }).catch(() => {
    $("headline").textContent = "Couldn't read the December drafts.";
    $("trial-board").textContent = "Try reloading the page.";
  });
  for (const e of EXAMPLES) account.add(new Option(e.name,e.ticker));
  account.onchange = () => load(account.value);
  $("ticker-form").onsubmit = e => {
    e.preventDefault();
    load(input.value);
    input.value = "";
  };
  $("chart").onclick = e => {
    const selected = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (selected && company) renderYear(company, Number(selected.dataset.year));
  };
  year.oninput = () => company && renderYear(company, brief.years[Number(year.value)]);
  draft.onscroll = syncHighlights;
  new ResizeObserver(syncHighlights).observe(draft);
  draft.oninput = () => {
    mode = "custom";
    if (company) customDrafts.set(company.cik, draft.value);
    check();
  };
  $("clear").onclick = () => {
    draft.value = "";
    draft.dispatchEvent(new Event("input"));
    draft.focus();
  };
  for (const id of ["excerpt","fresh","stale","custom"] as const) $(id).onclick = () => {
    if (!company) return;
    mode = id;
    draft.value = id === "custom" ? customDrafts.get(company.cik) ?? ""
      : id === "excerpt" ? excerpts.get(company.ticker) ?? "" : draftEmail(company, brief.fiscalYear, id === "stale");
    check();
  };
  $("review").onclick = e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    const start = Number(b.dataset.start);
    draft.focus();
    draft.setSelectionRange(start, Number(b.dataset.end));
    const mark = $("highlights").querySelectorAll("mark")[Number(b.dataset.index)];
    draft.scrollTop = mark.offsetTop - draft.clientHeight / 2;
    syncHighlights();
  };
  $("rules").onclick = () => openDetail("How it works", `
    <p>I find each figure, its measure and its fiscal year, and compare the number with the company's annual filing. A row is fully checked only when I can account for every other word around it: the rest of its sentence, the rest of its paragraph, any heading above it and the subject line. I accept a greeting, a sign-off, a thank-you and "per the 10-K" as they are. Everything else I quote as not read, so you can judge it yourself. Text in other paragraphs is outside what I read, unless it points at the figures (these, those, the numbers above).</p>
    <p>A bare year like 2025 or “last year” gives no cell. Write FY2025. For “up from” or “down from”, date both amounts.</p>
    <p>About, approximately, approx., roughly, around and ~ use the precision you wrote.</p>
    <p>Edits stay in this tab until you run check_draft.</p>`);
  $("sop").onclick = () => openDetail("Before you send", `
    <p>Tick each step as you review the sales brief.</p>
    ${["Check each difference against its source.","Look up figures with no cell and review estimates.","Check for a newer annual filing.","Open the source for a number you plan to quote.","Read the words, especially profit versus loss.","Turn uncertain supplier relationships into questions."].map(step => `<label class="step"><input type="checkbox">${step}</label>`).join("")}
    ${link("https://github.com/PohTeyToe/celestica-demo/blob/astra-next/outputs/SOP.md", "Seller checklist")}`);
  $("agent").onclick = () => {
    $("tools").hidden = !$("tools").hidden;
    $("agent").setAttribute("aria-expanded",String(!$("tools").hidden));
    $("agent").textContent = $("tools").hidden ? "Connect via MCP" : "Hide connection details";
  };
  $("command").textContent = `claude mcp add --transport http account-brief ${location.origin}/api/mcp`;
  send.onclick = runTool;
  const ticker = new URLSearchParams(location.search).get("t")?.toUpperCase() ?? "";
  load(TICKER_RE.test(ticker) ? ticker : "CLS");
}

start();
