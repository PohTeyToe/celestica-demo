import { truthOf, verifyFigure, type FigureSpec } from "../src/brief.ts";
import { conceptUrl } from "../src/edgar.ts";
import type { Company } from "../src/model.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const link = (url: string, label: string) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>`;
export const full = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US")}`;

export async function read<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({ error: "Couldn't read the response." }));
  if (!res.ok || body.error) throw new Error(body.error ?? "No response");
  return body;
}

const detail = $<HTMLDialogElement>("detail");
detail.querySelector("button")!.addEventListener("click", () => detail.close());
detail.addEventListener("click", e => {
  if (e.target !== detail) return;
  const rect = detail.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) detail.close();
});
export function openDetail(title: string, body: string) {
  $("detail-title").textContent = title;
  $("detail-body").innerHTML = body;
  detail.showModal();
  detail.scrollTop = 0;
}

export function receipt(company: Company, f: FigureSpec) {
  const verdict = verifyFigure(f);
  const formula = f.formula === "value" ? "" : f.formula === "change" ? "Change from the previous year" : "Share of revenue";
  const status = {verified: "Matches filing", wrong: "Mismatch", unverified: "Unverified"}[verdict.status];
  return `<p class="verdict ${verdict.status}">${esc(f.label)} · ${esc(f.text)} · ${status}</p>
    ${formula ? `<p class="fine">${formula} · ${truthOf(f)?.toFixed(3)}%</p>` : ""}
    ${f.sources.map(s => {
      const filing = company.filings.find(x => x.accession === s.accession);
      return `<div class="cell"><h3>FY${s.fiscalYear} &nbsp; ${full(s.value)}</h3>
        <code>${esc(s.tag)}</code><p class="fine">${esc(s.accession)}${filing ? ` · Filed ${esc(filing.filed)}` : ""}</p>
        ${filing ? link(filing.documentUrl, "Annual report") : ""} &nbsp; ${link(conceptUrl(company.cik, s.tag), "SEC history")}</div>`;
    }).join("")}`;
}
