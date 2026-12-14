import { cell, fmtMoney } from "../src/brief.ts";
import type { Company } from "../src/model.ts";
import { $, esc, link, openDetail, read, receipt } from "./ui.ts";
import { inspect, topics, type Trial, type Topic } from "./inspection.ts";
import factory from "./line.svg?raw";

function motion() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const control = $("pause");
  const stop = (paused: boolean) => {
    document.documentElement.classList.toggle("paused", paused);
    control.title = paused ? "Resume animation" : "Pause animation";
    control.setAttribute("aria-label", control.title);
    control.querySelector("path")!.setAttribute("d", paused ? "M6 5l9 5-9 5Z" : "M6 4v12M14 4v12");
  };
  control.onclick = () => stop(!document.documentElement.classList.contains("paused"));
  const sync = () => {
    control.hidden = reduced.matches;
    stop(reduced.matches);
  };
  reduced.onchange = sync;
  sync();
}

const modelName = (id: string) => id.replace(/^claude-sonnet-(\d+)-(\d+)$/, "Sonnet $1.$2");

function showInspection(company: Company, record: Trial["companies"][number], model: string, onRevision: (text: string) => void) {
  const run = record.briefs.v1;
  const fix = $<HTMLButtonElement>("fix");
  const source = $<HTMLButtonElement>("source");
  $("line").innerHTML = factory;
  motion();
  const keys = Object.keys(topics) as Topic[];
  const revisions = new Set<Topic>();
  for (const key of keys) {
    const button = document.createElement("button");
    button.textContent = topics[key];
    button.onclick = () => select(key, revisions.has(key));
    $("claims").append(button);
  }

  function select(key: Topic, edited: boolean) {
    const data = inspect(company, run, key, edited);
    if (!data) {
      $("headline").textContent = "This line couldn't be checked.";
      $("line").hidden = fix.disabled = source.disabled = true;
      return;
    }
    $("line").hidden = fix.disabled = source.disabled = false;
    const { source: figure, match, claim, year, displayed } = data;
    $("setup").textContent = `Celestica sales demo  /  ${company.name}  /  FY${year}`;
    $("headline").innerHTML = `${esc(data.title)} <span>${esc(data.highlight)}</span>${data.end}`;
    if (edited) revisions.add(key);
    else revisions.delete(key);
    $("claims").querySelectorAll("button").forEach((b, i) => {
      b.setAttribute("aria-pressed", String(keys[i] === key));
      b.classList.toggle("fixed", revisions.has(keys[i]));
      b.setAttribute("aria-label", topics[keys[i]] + (revisions.has(keys[i]) ? ", corrected" : ""));
    });
    onRevision(keys.map(k => inspect(company, run, k, revisions.has(k))?.text.replace(/^- /, "") ?? "").join("\n"));
    $("prompt").textContent = keys.length === revisions.size
      ? "These lines match. Read the rest before calling."
      : `One ${modelName(model)} draft used estimates from memory.`;
    $("paper-title").textContent = edited ? "Revised draft" : "Claude's draft";
    document.querySelectorAll(".paper-metric").forEach(el => el.textContent = data.label);
    $("claimed").textContent = displayed;
    $("actual").textContent = figure.text;
    $("symbol").setAttribute("d", match ? "m600 316 7 7 15-16" : "m602 307 18 18m0-18-18 18");
    $("scene-title").textContent = `${data.label}. Draft ${displayed}. Annual report ${figure.text}. ${match ? "Match" : "Mismatch"}.`;
    $("top").classList.toggle("match", match);
    if (!document.documentElement.classList.contains("paused")) $("line").getAnimations({subtree: true}).forEach(a => a.currentTime = 0);
    fix.innerHTML = edited ? "↶ &nbsp; Undo correction" : "Fix this line &nbsp; ✓";
    fix.onclick = () => select(key, !edited);
    source.onclick = () => openDetail("Behind the figure", `
      <p>${esc(company.name)} · FY${year}</p>
      <p class="fine">Claude’s original line from memory</p>
      <blockquote>${esc(claim.context.replace(/^- /,""))}</blockquote>
      ${edited ? `<p>Revision · ${esc(data.text)}</p>` : ""}
      ${receipt(company, figure)}
      ${record.latestFiscalYear > year ? `<p>For the call, check the newer FY${record.latestFiscalYear} report too.</p>` : ""}

      ${link(`https://github.com/PohTeyToe/celestica-demo/blob/main/runs/${company.ticker}/v1.md`, "Original brief")}`);
  }
  select("rev", false);
}

function results(d: Trial, mercury: Company, record: Trial["companies"][number]) {
  const { v1, v2 } = d.totals;
  const bar = (s: typeof v1) => `<td><div class="meter" style="--figures:${s.figures}"><i style="width:${100*s.verified/s.figures}%"></i></div>${s.verified} of ${s.figures}</td>`;
  const behind = d.companies.filter(c => c.latestFiscalYear === c.briefs.v1.latestYearQuoted + 1).length;
  const text = d.companies.flatMap(c => c.briefs.v2.report.figures).filter(f => f.status === "verified" && f.matched?.startsWith("10-K")).length;
  const tools = new Set(d.companies.flatMap(c => c.briefs.v2.toolCalls.map(call => call.tool)));
  const loss = cell(mercury, "operating_income", record.briefs.v1.latestYearQuoted);
  const miss = loss && loss.value < 0 && record.briefs.v1.text.includes("modestly positive")
    ? `<p class="miss">The checker missed “modestly positive” for Mercury’s FY${loss.fiscalYear} operating result. It was a ${fmtMoney(-loss.value)} loss.</p>` : "";
  $("trial-board").innerHTML = `
    <p>From memory, Claude got ${v1.wrong} of ${v1.figures} figures wrong. With filing tools, ${v2.verified} of ${v2.figures} matched.</p>
    <p class="fine">${d.companies.length === 4 ? "Four" : d.companies.length} saved ${esc(modelName(d.model))} comparisons, scored by the December number checker.</p>
    <table>
      <thead><tr><th scope="col">Company</th><th scope="col">Memory</th><th scope="col">MCP tools</th></tr></thead>
      <tbody>${d.companies.map(c => `<tr><th scope="row"><button data-ticker="${esc(c.ticker)}">${esc(c.name)}</button></th>${bar(c.briefs.v1.report.summary)}${bar(c.briefs.v2.report.summary)}</tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">Matched</th>${bar(v1)}${bar(v2)}</tr></tfoot>
    </table>
    <div id="sample"></div>
    ${miss}`;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-ticker]")) {
    b.closest("tr")!.onclick = event => {
      if (event.target !== b) b.click();
    };
    b.onclick = () => {
      const c = d.companies.find(x => x.ticker === b.dataset.ticker)!;
      document.querySelectorAll("[data-ticker]").forEach(other => other.setAttribute("aria-pressed",String(other === b)));
      $("sample").innerHTML = `<div><h3>${esc(c.name)}</h3><small>${esc(c.market)} · our pick</small>
        <p>Memory · FY${c.briefs.v1.latestYearQuoted}<br>Latest filing · FY${c.latestFiscalYear}</p></div>
        <div><div class="switch" id="versions"><button>Memory</button><button>With tools</button></div>
        <div id="marks"></div><p id="example" aria-live="polite"></p></div>`;
      $("versions").querySelectorAll("button").forEach((button, i) => {
        button.onclick = () => {
          $("versions").querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === button)));
          const figures = c.briefs[i ? "v2" : "v1"].report.figures;
          $("marks").replaceChildren();
          for (const f of figures) {
            const mark = document.createElement("button");
            mark.className = f.status;
            mark.textContent = f.raw;
            mark.setAttribute("aria-label", f.raw + ", " + f.status);
            mark.onclick = () => {
              $("marks").querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === mark)));
              $("example").innerHTML = `<strong class="${f.status}">${f.matched ? "Matched" : f.status === "wrong" ? "Wrong" : "Unverified"}</strong> · ${esc(f.matched ?? f.expected ?? "")}
                <q>${esc(f.context.replace(/^- /,"").replaceAll("—",", "))}</q>`;
            };
            $("marks").append(mark);
          }
          ($("marks").querySelector<HTMLButtonElement>(".wrong") ?? $("marks").querySelector("button"))?.click();
        };
      });
      $("versions").querySelector("button")!.click();
    };
    if (b.dataset.ticker === record.ticker) b.click();
  }
  $("method").onclick = () => openDetail("The December test", `
    <p>${esc(d.ranAt)} · ${esc(d.model)} · One run per draft.</p>
    <p>Claude drafted a brief from memory for one company per Celestica ATS market. ${behind} of ${d.companies.length} used figures a fiscal year behind the latest report.</p>
    <p>For a second draft, Claude could use ${tools.size} MCP tools over saved SEC EDGAR filings.</p>
    <pre>${[...tools].map(esc).join("\n")}</pre>
    <p>${v2.verified-text} figures matched XBRL cells and ${text} matched the business text. ${v2.citationsResolved} of ${v2.citations} citations resolved to a saved cell or excerpt.</p>
    <p class="fine">The historical check scored numbers and citations. The live editor uses a separate, stricter check.</p>
    ${link("https://github.com/PohTeyToe/celestica-demo/blob/main/src/server.ts", "December server")}`);
}

export async function replay(onRevision: (text: string) => void) {
  const [trial, saved] = await Promise.all([read<Trial>("/experiment.json"), read<{company: Company}>("/snapshot/MRCY.json")]);
  const mercury = trial.companies.find(c => c.ticker === saved.company.ticker)!;
  showInspection(saved.company, mercury, trial.model, onRevision);
  results(trial, saved.company, mercury);
}
