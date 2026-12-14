import "@fontsource-variable/archivo/standard.css";
import "./style.css";
import { buildBrief, cell, draftEmail, fmtMoney, verifyFigure, type Brief, type FigureSpec } from "../src/brief.ts";
import { checkDraft } from "../src/draft-check.ts";
import { MANUFACTURERS, TICKER_RE, type LiveCompany, type Mention } from "../src/edgar.ts";
import { EXAMPLES } from "../src/examples.ts";
import { $, esc, link, openDetail, read, receipt } from "./ui.ts";
import { replay } from "./trial.ts";

type Scan = { url: string; mentions: Mention[] };
type Snapshot = { company: LiveCompany; mentions: Scan };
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
let excerpt = "";
let scan: Scan | undefined;
let picked: string | undefined;
let supplierId = 0;
const customDrafts = new Map<number, string>();

function display(c: LiveCompany, saved?: Scan) {
  const same = c.cik === company?.cik;
  const unchanged = same && JSON.stringify(company?.facts) === JSON.stringify(c.facts);
  if (!same) {
    picked = c.ticker === "MRCY" ? "LAZR" : c.ticker;
    mode = customDrafts.has(c.cik) ? "custom" : c.ticker === "MRCY" ? "excerpt" : "fresh";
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
  $("checking").textContent = `${c.ticker} filing check`;
  send.textContent = `Send ${c.ticker} draft to check_draft`;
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
    if (example) {
      c.ticker = example.ticker;
      c.name = example.name;
      if (example.segment) {
        c.segment = example.segment;
        c.segmentNote = "our pick";
      }
    }
    display(c);
    status.textContent = `SEC EDGAR · ${c.legalName} · Retrieved ${new Date(c.fetchedAt).toLocaleString()}`;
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
  if (mode === "excerpt") draft.value = excerpt;
  else if (mode !== "custom") draft.value = draftEmail(c, fiscalYear, mode === "stale");
  check();
}

function check() {
  toolId++;
  response.hidden = true;
  send.disabled = !draft.value.trim() || !company;
  if (!company) return;
  const fy = brief.fiscalYear;
  $("fresh").textContent = `Mock FY${fy}`;
  $("excerpt").hidden = !excerpt || company.ticker !== "MRCY";
  $("custom").hidden = !customDrafts.has(company.cik);
  for (const id of ["excerpt", "fresh", "stale", "custom"]) $(id).setAttribute("aria-pressed", String(mode === id));
  $("draft-note").textContent = mode === "stale"
    ? `Mock mix-up · FY${fy-1} figures under an FY${fy} label.`
    : `Numbers only. Without a year, the check uses FY${brief.years.at(-1)}. Read the wording yourself.`;
  const { summary, figures } = checkDraft(draft.value,company);
  $("review").innerHTML = figures.length ? `
    <div class="counts"><span class="verified">${summary.verified} matched</span><span class="wrong">${summary.wrong} wrong</span><span class="unsupported">${summary.unsupported} unverified</span></div>
    <ul>${figures.map(f => `<li><button class="${f.status}" data-start="${f.start}" data-end="${f.end}">
      <b>${esc(f.raw)}</b><span>${f.status === "wrong" ? "Filing · " : ""}${esc((f.matched ?? (f.status === "wrong" ? f.expected : null) ?? f.note).replace("Revenue change vs prior year","Revenue growth"))}</span></button></li>`).join("")}</ul>`
    : "<p>No amounts or percentages to check yet.</p>";
}

// Start with an actual Celestica mention. Keep the live account available without replacing a draft.
async function suppliers(active: LiveCompany, error?: string) {
  const request = ++supplierId;
  const choices = [active, ...EXAMPLES.filter(e => ["LAZR", "ANET", "ENPH", "CLS"].includes(e.ticker) && e.ticker !== active.ticker)];
  const selected = picked ?? active.ticker;
  $("scan-note").textContent = `Look for ${MANUFACTURERS.length} contract manufacturers in a company’s annual filing. A name alone doesn't prove a partnership.`;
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
  $("folder-tab").textContent = c.ticker;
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
        <p class="question">${m.role === "relationship change" ? "Ask on the call · Who handles assembly today?" : m.role === "supply chain" ? "Ask on the call · Which steps still need a second supplier?" : "Ask on the call · Which parts of production stay in-house?"}</p>`;
    };
    names.append(b);
  }
  names.querySelector("button")!.click();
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
    const { summary } = JSON.parse(reply);
    response.innerHTML = `<p>Server check · ${summary.verified} matched, ${summary.wrong} wrong, ${summary.unsupported} unverified</p>
      <details><summary>Full response</summary><pre></pre></details>`;
    response.querySelector("pre")!.textContent = reply;
  } catch {
    if (id === toolId) response.textContent = "No tool response. Try again.";
  }
}

function start() {
  replay(text => {
    if (excerpt === text) return;
    excerpt = text;
    if (mode === "excerpt") draft.value = text;
    check();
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
      : id === "excerpt" ? excerpt : draftEmail(company, brief.fiscalYear, id === "stale");
    check();
  };
  $("review").onclick = e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    draft.focus();
    draft.setSelectionRange(Number(b.dataset.start), Number(b.dataset.end));
  };
  $("rules").onclick = () => openDetail("How it works", `
    <p>Choose the company yourself. The checker reads the measure, direction and fiscal year near each amount. It can't verify company names or prose.</p>
    <p>It compares the number at the precision shown with the corresponding SEC filing cells. Quarters and unclear claims stay unverified.</p>
    <p>Editing happens in this tab. Only the live tool button sends draft text to the server. No model runs here.</p>`);
  $("sop").onclick = () => openDetail("Before you send", `
    <p>Tick each step as you review the sales brief.</p>
    ${["Fix or remove every wrong number.","Look up unverified claims, even rough estimates.","Check for a newer annual filing.","Open the source for a number you plan to quote.","Read the words, especially profit versus loss.","Turn uncertain supplier relationships into questions."].map(step => `<label class="step"><input type="checkbox">${step}</label>`).join("")}
    ${link("https://github.com/PohTeyToe/celestica-demo/blob/main/outputs/SOP.md", "Seller checklist")}`);
  $("agent").onclick = () => {
    $("tools").hidden = !$("tools").hidden;
    $("agent").setAttribute("aria-expanded",String(!$("tools").hidden));
    $("agent").textContent = $("tools").hidden ? "Try the tools ↗" : "Hide tools ↑";
  };
  $("command").textContent = `claude mcp add --transport http account-brief ${location.origin}/api/mcp`;
  send.onclick = runTool;
  const ticker = new URLSearchParams(location.search).get("t")?.toUpperCase() ?? "";
  load(TICKER_RE.test(ticker) ? ticker : "MRCY");
}

start();
