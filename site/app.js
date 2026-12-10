// Replays the saved agent runs and checker results. No network calls beyond data.json.
const LABEL = { v1: "Memory only", v2: "With filing tools" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const data = await (await fetch("data.json")).json();
let current = data.companies[0].ticker;
let mobileVersion = "v1";

function scoreCards() {
  const t = data.totals;
  const card = (v, big, line) => `<div class="card ${v}"><p class="card-label">${LABEL[v]}</p><p class="card-big">${big}</p><p class="card-line">${line}</p></div>`;
  const stale = data.companies.filter((c) => c.briefs.v1.latestYearQuoted < c.latestFiscalYear).length;
  $("#score-cards").innerHTML =
    card("v1", `${t.v1.verified} of ${t.v1.figures}`, `figures matched the filings. ${t.v1.wrong} were wrong. ${stale} of ${data.companies.length} drafts stopped a fiscal year before the latest 10-K.`) +
    card("v2", `${t.v2.verified} of ${t.v2.figures}`, `figures matched the filings. ${t.v2.citationsResolved} of ${t.v2.citations} citations point at one exact filing value; ${t.v2.citationsPartial} name the filing but not the value.`);
}

function evalTable() {
  const rows = [];
  for (const c of data.companies) {
    for (const v of ["v1", "v2"]) {
      const s = c.briefs[v].report.summary;
      const b = c.briefs[v];
      const stale = b.latestYearQuoted < c.latestFiscalYear;
      rows.push(`<tr class="${v === "v2" ? "pair-end" : ""}">
        ${v === "v1" ? `<th scope="row" rowspan="2">${esc(c.name)} <span class="muted">${c.ticker}</span></th>` : ""}
        <td>${LABEL[v]}</td><td class="n">${s.figures}</td><td class="n ok-t">${s.verified}</td><td class="n ${s.wrong ? "bad-t" : ""}">${s.wrong}</td><td class="n">${s.unsupported}</td>
        <td class="n">${s.citations ? `${s.citationsResolved} of ${s.citations}` : "none given"}</td>
        <td>FY${b.latestYearQuoted}${stale ? ` <span class="bad-t">(10-K for FY${c.latestFiscalYear} is out)</span>` : ""}</td></tr>`);
    }
  }
  $("#eval-table tbody").innerHTML = rows.join("");
}

function picker() {
  $("#picker").innerHTML = data.companies.map((c) => `<button role="tab" data-t="${c.ticker}" aria-selected="${c.ticker === current}"><span class="t">${c.ticker}</span><span class="m">${esc(c.market)}</span></button>`).join("");
  $("#picker").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    current = b.dataset.t;
    render();
  };
  $("#version-toggle").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    mobileVersion = b.dataset.v;
    render();
  };
}

const shortTag = (raw) => {
  const fy = raw.match(/FY\s?\d{4}/i)?.[0] ?? "";
  if (/10-K/i.test(raw) && /item\s*1/i.test(raw)) return "10-K Item 1";
  const tag = raw.replace(/\d{10}-\d{2}-\d{6}/, "").match(/(?:us-gaap:)?([A-Z][A-Za-z]{3,})/)?.[1];
  return [fy, tag ? tag.replace(/FromContractWithCustomerExcludingAssessedTax$/, "") : ""].filter(Boolean).join(" · ") || "filing";
};

// Render the brief's Markdown, wrapping each checked figure and citation by its offsets.
function renderBrief(text, report, company) {
  const marks = [
    ...report.figures.map((f) => ({ start: f.start, end: f.end, type: "fig", f })),
    ...report.citations.map((c) => ({ start: c.start, end: c.end, type: "cite", c })),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  // One bracket can hold several sources; show it once.
  const seen = new Set();
  const uniq = marks.filter((m) => {
    const k = `${m.start}:${m.end}`;
    if (m.type === "cite" && seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const filingUrl = (raw) => {
    const accn = raw.match(/\d{10}-\d{2}-\d{6}/)?.[0];
    return company.filings.find((f) => f.accession === accn)?.indexUrl;
  };

  const markHtml = (m, inner) => {
    if (m.type === "fig") {
      const f = m.f;
      const cls = f.status === "verified" ? "ok" : f.status === "wrong" ? "bad" : "none";
      const title = f.status === "verified" ? `Matches ${f.matched}` : f.status === "wrong" ? `Filing says ${f.expected}` : "No filing value or 10-K text backs this number";
      let after = "";
      if (f.status === "wrong") after = `<span class="expected">filing: ${esc(f.expected)}${f.offByPercent !== undefined ? `, off by ${Math.abs(f.offByPercent).toFixed(1)}%` : ""}</span>`;
      if (f.status === "unsupported") after = `<span class="expected none-t">no source</span>`;
      return `<span class="fig ${cls}" title="${esc(title)}" tabindex="0">${inner}</span>${after}`;
    }
    const parts = report.citations.filter((c) => c.start === m.start);
    return parts.map((c) => {
      const url = filingUrl(c.raw);
      const cls = c.status === "resolved" ? "" : c.status;
      const label = esc(shortTag(c.raw));
      const title = esc(`${c.raw} : ${c.status}, ${c.note}`);
      return url ? `<a class="cite ${cls}" href="${url}" target="_blank" rel="noopener" title="${title}">${label}</a>` : `<span class="cite ${cls}" title="${title}">${label}</span>`;
    }).join("");
  };

  const inline = (lineStart, lineText) => {
    const lineEnd = lineStart + lineText.length;
    let out = "", pos = lineStart, bold = false;
    const plain = (s) => esc(s).replace(/\*\*/g, () => ((bold = !bold) ? "<strong>" : "</strong>"));
    for (const m of uniq.filter((x) => x.start >= lineStart && x.start < lineEnd)) {
      if (m.start < pos) continue;
      out += plain(text.slice(pos, m.start));
      out += markHtml(m, esc(text.slice(m.start, m.end)));
      pos = m.end;
    }
    out += plain(text.slice(pos, lineEnd));
    if (bold) out += "</strong>";
    return out;
  };

  let html = "", offset = 0, inList = false;
  for (const line of text.split("\n")) {
    const start = offset;
    offset += line.length + 1;
    const h = line.match(/^(#{1,3})\s+/);
    const li = line.match(/^\s*[-*]\s+/);
    if (!li && inList) { html += "</ul>"; inList = false; }
    if (!line.trim()) continue;
    if (h) html += `<h${h[1].length + 2}>${inline(start + h[0].length, line.slice(h[0].length))}</h${h[1].length + 2}>`;
    else if (li) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += `<li>${inline(start + li[0].length, line.slice(li[0].length))}</li>`;
    } else html += `<p>${inline(start, line)}</p>`;
  }
  if (inList) html += "</ul>";
  return html;
}

function briefColumn(c, v) {
  const b = c.briefs[v];
  const s = b.report.summary;
  const wrong = b.report.figures.filter((f) => f.status !== "verified");
  return `<article class="brief ${v}" data-v="${v}">
    <header class="brief-head">
      <h3>${LABEL[v]}</h3>
      <p class="brief-score"><span class="ok-t">${s.verified} of ${s.figures} match</span>${s.wrong ? ` · <span class="bad-t">${s.wrong} wrong</span>` : ""}${s.unsupported ? ` · ${s.unsupported} no source` : ""}${s.citations ? ` · ${s.citationsResolved} of ${s.citations} citations traced` : " · no citations"}</p>
      <p class="muted small">${b.run.model}, ${(b.run.durationMs / 1000).toFixed(0)}s, ${b.run.turns} turn${b.run.turns === 1 ? "" : "s"}${v === "v2" ? `, ${b.toolCalls.length} tool calls` : ", no tools"}</p>
    </header>
    <div class="brief-body">${renderBrief(b.text, b.report, c)}</div>
    ${wrong.length ? `<details class="misses"><summary>${wrong.length} number${wrong.length === 1 ? "" : "s"} to fix, with the exact text</summary><ul>${wrong.map((f) => `<li><q>${esc(f.context)}</q><br><span class="bad-t">${esc(f.raw)}</span> ${f.expected ? `vs filing ${esc(f.expected)}` : "has no filing value or 10-K text behind it"}</li>`).join("")}</ul></details>` : ""}
    <details class="prompt"><summary>Prompt sent to the agent</summary><pre>${esc(b.prompt)}</pre></details>
  </article>`;
}

function calls(c) {
  const list = c.briefs.v2.toolCalls;
  $("#calls-note").textContent = `${c.name}, tool-backed draft: ${list.length} calls over stdio to the sec-filings MCP server. The memory-only draft had no tools.`;
  $("#calls").innerHTML = list.map((call) => {
    let out = call.output ?? "";
    try { out = JSON.stringify(JSON.parse(out), null, 2); } catch { /* keep raw */ }
    return `<li><code class="call">${esc(call.tool)}(${esc(JSON.stringify(call.input))})</code>${call.isError ? ' <span class="bad-t">error</span>' : ""}<details><summary>Response (${out.length.toLocaleString()} characters)</summary><pre>${esc(out)}</pre></details></li>`;
  }).join("");
}

function accounts() {
  const rows = data.table;
  const cols = Object.keys(rows[0]);
  const head = { ticker: "Ticker", company: "Company", market: "ATS market (demo pick)", fiscal_year: "Year", period_end: "Period end", revenue_usd_m: "Revenue ($M)", revenue_growth_pct: "Revenue growth %", gross_margin_pct: "Gross margin %", rd_share_of_revenue_pct: "R&D % of revenue", brief_figures_verified: "Brief figures verified", brief_citations_resolved: "Citations traced", source_10k: "Source 10-K" };
  const num = new Set(["revenue_usd_m", "revenue_growth_pct", "gross_margin_pct", "rd_share_of_revenue_pct"]);
  $("#accounts thead").innerHTML = `<tr>${cols.map((k) => `<th scope="col" class="${num.has(k) ? "n" : ""}">${esc(head[k] ?? k)}</th>`).join("")}</tr>`;
  $("#accounts tbody").innerHTML = rows.map((r) => `<tr>${cols.map((k) => `<td class="${num.has(k) ? "n" : ""}">${k === "source_10k" ? `<a href="${esc(r[k])}" target="_blank" rel="noopener">10-K</a>` : esc(k === "revenue_usd_m" ? Number(r[k]).toLocaleString("en-US", { minimumFractionDigits: 1 }) : r[k])}</td>`).join("")}</tr>`).join("");
  $("#copy-tsv").onclick = async () => {
    const tsv = [cols.map((k) => head[k] ?? k).join("\t"), ...rows.map((r) => cols.map((k) => r[k]).join("\t"))].join("\n");
    try {
      await navigator.clipboard.writeText(tsv);
      $("#copy-status").textContent = "Copied. Paste into cell A1.";
    } catch {
      $("#copy-status").textContent = "Copy blocked by the browser. Use Download CSV.";
    }
  };
}

function render() {
  const c = data.companies.find((x) => x.ticker === current);
  for (const b of document.querySelectorAll("#picker button")) b.setAttribute("aria-selected", String(b.dataset.t === current));
  for (const b of document.querySelectorAll("#version-toggle button")) b.setAttribute("aria-selected", String(b.dataset.v === mobileVersion));
  $("#company-line").innerHTML = `${esc(c.name)} (${c.ticker}), ${esc(c.market)}. Latest 10-K: FY${c.latestFiscalYear}, <a href="${c.filings.at(-1).indexUrl}" target="_blank" rel="noopener">${c.filings.at(-1).accession}</a>, filed ${c.filings.at(-1).filed}.`;
  $("#briefs").innerHTML = briefColumn(c, "v1") + briefColumn(c, "v2");
  $("#briefs").dataset.show = mobileVersion;
  calls(c);
}

scoreCards();
evalTable();
picker();
accounts();
render();
$("#model-name").textContent = data.model;
$("#foot-meta").textContent = `Filing data retrieved ${data.retrieved}. Agent runs ${data.ranAt}, model ${data.model}. Results are from one run per draft; a rerun can differ.`;
