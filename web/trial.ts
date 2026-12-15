import { checkDraft, summaryText } from "../src/draft-check.ts";
import { buildBrief, cell, fmtMoney } from "../src/brief.ts";
import type { Company } from "../src/model.ts";
import { $, esc, link, openDetail, read, receipt } from "./ui.ts";
import { inspect, inspectLatest, topics, type Trial, type Topic } from "./inspection.ts";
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

type Revision = (ticker: string, text: string, activate: boolean) => void;
type Recording = Trial["companies"][number];
// Keep all evidence on the same immutable revision as the recording folder.
const recording = $<HTMLAnchorElement>("runs").href.replace("/tree/","/blob/");
const rawLink = (ticker: string) => link(`${recording}/${ticker}/v1.md`, "Original brief");
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", {month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});

function showInspection(cls: Company, mercury: Company, first: Trial, second: Trial, revise: Revision, luminar: Company, notice: string, sentence: string) {
  const saved = second.companies.find(c => c.ticker === cls.ticker)!.briefs.v1;
  const original = first.companies.find(c => c.ticker === mercury.ticker)!.briefs.v1;
  const latest = inspectLatest(cls,saved);
  if (!latest) throw new Error("Missing Celestica recording or filing.");
  const {previous, revenue, growth, claim, omission, filing, previousYear, year, increase} = latest;
  const income = cell(cls,"net_income",year)!;
  const luminarRun = second.companies.find(c => c.ticker === luminar.ticker)!.briefs.v1;
  const fix = $<HTMLButtonElement>("fix");
  const source = $<HTMLButtonElement>("source");
  $("line").innerHTML = factory;
  motion();
  const keys = Object.keys(topics) as Topic[];
  const edits = new Set<Topic>();
  let updated = false;
  let topic: Topic = "rev";
  $("claims").innerHTML = '<button>Celestica</button><button>Mercury</button><button>Luminar</button>';
  const [home, other, names] = $("claims").querySelectorAll("button");
  home.onclick = () => celestica(true);
  other.onclick = () => select(topic);
  names.onclick = () => {
    $("setup").textContent = "Luminar  /  Contract manufacturing";
    $("headline").innerHTML = "Who handles assembly for <span>Luminar today?</span>";
    scene(luminar,luminarRun,false,false,"Celestica","Termination","Has used","Notice of");
    fix.textContent = "Read the notice";
    fix.onclick = () => openDetail("Luminar’s 10-K", `
      <blockquote>${esc(notice)}</blockquote>
      <p>Who handles assembly today?</p>
      ${link(buildBrief(luminar).filing!.documentUrl,"Luminar filing")}`);
    source.onclick = () => openDetail("What Claude wrote", luminarContext(sentence));
    revise(luminar.ticker,"",true);
  };
  $("topics").className = "switch";
  for (const key of keys) {
    const button = document.createElement("button");
    button.textContent = topics[key];
    button.onclick = () => select(key);
    $("topics").append(button);
  }
  function scene(c: Company, run: Recording["briefs"]["v1"], edited: boolean, match: boolean,
      draft: string, actual: string, left: string, right: string) {
    const stale = c === cls && !edited;
    home.setAttribute("aria-pressed",String(c === cls));
    other.setAttribute("aria-pressed",String(c === mercury));
    names.setAttribute("aria-pressed",String(c === luminar));
    $("top").classList.toggle("mention",c === luminar);
    $("source-label").textContent = c === luminar ? "Read the draft" : "See the evidence";
    $("topics").hidden = c !== mercury;
    $("prompt").textContent = `One ${modelName(run.run.model)} draft from memory · ${shortDate(run.run.startedAt)}`;
    $("paper-title").textContent = edited ? "Revised draft" : "Claude's draft";
    $("draft-label").textContent = left;
    $("actual-label").textContent = right;
    $("claimed").textContent = draft;
    $("actual").textContent = actual;
    $("symbol").setAttribute("d", c === luminar ? "M604 309a7 7 0 1 1 10 6l-3 3v1m0 6v1" : stale ? "M611 302v14l9 6" : match ? "m600 316 7 7 15-16" : "m602 307 18 18m0-18-18 18");
    $("scene-title").textContent = `${c.name}. Draft ${left} ${draft}. Annual report ${right} ${actual}.`;
    $("top").classList.toggle("match",match);
    $("top").classList.toggle("stale",stale);
    if (!document.documentElement.classList.contains("paused")) $("line").getAnimations({subtree: true}).forEach(a => a.currentTime = 0);
    fix.disabled = source.disabled = false;
  }
  function celestica(activate: boolean) {
    $("setup").textContent = "Celestica sales demo";
    $("headline").innerHTML = updated
      ? `Celestica’s brief now includes <span>FY${year}.</span>`
      : "Claude’s Celestica brief stops <span>a year short.</span>";
    scene(cls, saved, updated, updated, updated ? revenue.text : claim.raw, revenue.text,
      `FY${updated ? year : previousYear} revenue`, `FY${year} revenue`);
    fix.textContent = updated ? "↶ Undo update" : `Use FY${year} →`;
    fix.onclick = () => {
      updated = !updated;
      celestica(true);
    };
    source.onclick = () => openDetail("The missing year", `
      <p>Claude gave the right figure for FY${previousYear} and flagged the gap.</p>
      <blockquote>${esc(claim.context.replace(/^- /,""))}</blockquote>
      <blockquote>${esc(omission)}</blockquote>
      <p>Celestica filed on ${shortDate(filing.filed)}. Revenue rose ${increase} (${growth.text}) in FY${year}.</p>
      ${receipt(cls,revenue)}${receipt(cls,previous)}${rawLink(cls.ticker)}`);
    const email = `Hi Dana,\n\nCelestica’s FY${year} revenue was ${updated ? revenue.text : claim.raw}. FY${year} net income was ${fmtMoney(income.value)}.\n\nCould we talk Thursday about where you need more assembly capacity?`;
    revise(cls.ticker, email, activate);
  }
  function mercuryText() {
    return keys.map(k => inspect(mercury,original,k,edits.has(k))!.text.replace(/^- /,"")).join("\n");
  }
  function select(key: Topic) {
    topic = key;
    const edited = edits.has(key);
    const data = inspect(mercury, original, key, edited);
    if (!data) return;
    $("setup").textContent = `Mercury Systems  /  FY${data.year}  /  Draft estimates`;
    $("headline").innerHTML = `${esc(data.title)} <span>${esc(data.highlight)}</span>${data.end}`;
    scene(mercury,original,edited,data.match,data.displayed,data.source.text,data.label,data.label);
    $("topics").querySelectorAll("button").forEach((b,i) => {
      b.setAttribute("aria-pressed", String(keys[i] === key));
      b.classList.toggle("fixed", edits.has(keys[i]));
    });
    fix.textContent = edited ? "↶ Undo correction" : "Fix this line ✓";
    fix.onclick = () => {
      if (edited) edits.delete(key);
      else edits.add(key);
      select(key);
    };
    source.onclick = () => openDetail("Behind the figure", `
      <p>${esc(mercury.name)} · FY${data.year} · From memory</p>
      <blockquote>${esc(data.claim.context.replace(/^- /,""))}</blockquote>
      ${edited ? `<p>Revision · ${esc(data.text)}</p>` : ""}
      ${receipt(mercury,data.source)}${rawLink(mercury.ticker)}`);
    revise(mercury.ticker,mercuryText(),true);
  }
  celestica(false);
  revise(mercury.ticker,mercuryText(),false);
}


function results(d: Trial, saved: Map<string, Company>, followup: boolean) {
  const { v1, v2 } = d.totals;
  const bar = (s: typeof v1) => `<td><div class="meter" style="--figures:${s.figures}"><i style="width:${100*s.verified/s.figures}%"></i></div>${s.verified} of ${s.figures}</td>`;
  const behind = d.companies.filter(c => c.latestFiscalYear === c.briefs.v1.latestYearQuoted + 1).length;
  const text = d.companies.flatMap(c => c.briefs.v2.report.figures).filter(f => f.status === "verified" && f.matched?.startsWith("10-K")).length;
  const tools = new Set(d.companies.flatMap(c => c.briefs.v2.toolCalls.map(call => call.tool)));
  const mercury = saved.get("MRCY")!;
  const loss = cell(mercury, "operating_income", d.companies.find(c => c.ticker === "MRCY")?.briefs.v1.latestYearQuoted ?? 0);
  const error = d.companies.find(c => c.ticker === "LAZR")?.briefs.v2.report.figures.find(f => f.status === "wrong");
  const detail = followup && error ? `Luminar’s tool draft gave ${esc(error.raw)} revenue growth for FY${error.context.match(/FY(\d+)/)?.[1]}. The filing figures give ${esc(error.expected?.split(" ").at(-1) ?? "")}.`
    : loss && loss.value < 0 ? `The checker missed “modestly positive” for Mercury’s FY${loss.fiscalYear} operating loss of ${fmtMoney(-loss.value)}.` : "";
  $("trial-board").innerHTML = `
    <p>${v1.wrong} wrong from memory${v1.unsupported ? ", "+v1.unsupported+" unsupported" : ""}. ${v2.wrong} wrong with tools.</p>
    <p class="fine">${shortDate(d.ranAt)} · ${d.companies.length} saved ${esc(modelName(d.model))} comparisons, scored by the December number checker.</p>
    <table>
      <thead><tr><th scope="col">Company</th><th scope="col">Memory</th><th scope="col">MCP tools</th></tr></thead>
      <tbody>${d.companies.map(c => `<tr><th scope="row"><button data-ticker="${esc(c.ticker)}">${esc(c.name)}</button></th>${bar(c.briefs.v1.report.summary)}${bar(c.briefs.v2.report.summary)}</tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">Matched</th>${bar(v1)}${bar(v2)}</tr></tfoot>
    </table>
    <div id="sample"></div>
    <p class="miss">${detail}</p>`;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-ticker]")) {
    b.closest("tr")!.onclick = event => {
      if (event.target !== b) b.click();
    };
    b.onclick = () => {
      const c = d.companies.find(x => x.ticker === b.dataset.ticker)!;
      document.querySelectorAll("[data-ticker]").forEach(other => other.setAttribute("aria-pressed",String(other === b)));
      $("sample").innerHTML = `<div><h3>${esc(c.name)}</h3><small>${esc(c.market)}</small>
        <p>Memory · FY${c.briefs.v1.latestYearQuoted}<br>Latest filing · FY${c.latestFiscalYear}</p></div>
        <div><div class="switch" id="versions"><button>Memory</button><button>With tools</button></div>
        <div id="marks"></div><p id="example" aria-live="polite"></p><p id="today" class="fine"></p></div>`;
      $("versions").querySelectorAll("button").forEach((button, i) => {
        button.onclick = () => {
          $("versions").querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === button)));
          const run = c.briefs[i ? "v2" : "v1"];
          const figures = run.report.figures;
          const live = checkDraft(run.text,saved.get(c.ticker)!);
          $("today").textContent = `Today’s editor · ${summaryText(live.summary)}`;
          $("marks").replaceChildren();
          for (const f of figures) {
            const mark = document.createElement("button");
            const status = f.status === "verified" ? "matched" : f.status;
            mark.className = status;
            mark.textContent = f.raw;
            mark.setAttribute("aria-label", f.raw + ", " + status);
            mark.onclick = () => {
              $("marks").querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === mark)));
              $("example").innerHTML = `<strong class="${status}">${f.matched ? "Matched" : f.status === "wrong" ? "Wrong" : "Unsupported"}</strong> · ${esc(f.matched ?? f.expected ?? "")}
                <q>${esc(f.context.replace(/^- /,"").replaceAll("—",", "))}</q>`;
            };
            $("marks").append(mark);
          }
          ($("marks").querySelector<HTMLButtonElement>(".wrong") ?? $("marks").querySelector("button"))?.click();
        };
      });
      $("versions").querySelector("button")!.click();
    };
    if (b.dataset.ticker === (followup ? "CLS" : "MRCY")) b.click();
  }
  $("method").onclick = () => openDetail(followup ? "The follow-up" : "The December test", `
    <p>${esc(d.ranAt)} · ${esc(d.model)} · One run per draft.</p>
    <p>${behind} of ${d.companies.length} memory drafts used figures a fiscal year behind the latest report.</p>
    <p>For a second draft, Claude could use ${tools.size} MCP tools over saved SEC EDGAR filings.</p>
    <pre>${[...tools].map(esc).join("\n")}</pre>
    <p>${v2.verified-text} figures matched XBRL cells and ${text} matched the business text. ${v2.citationsResolved} of ${v2.citations} citations resolved to a saved cell or excerpt.</p>
    ${followup ? "<p>The business excerpt tool failed for all three companies. The figures come from saved snapshots.</p>" : ""}
    <p class="fine">These are the recorded number and citation scores. Today’s editor counts only comparisons with a named filing cell.</p>
    ${link(new URL("../src/server.ts",recording+"/").href, "December server")}`);
}

function luminarContext(sentence: string) {
  return `<blockquote>${esc(sentence)}</blockquote>
    <p>The draft also mentioned Chapter 11 and advised checking supplier relationships.</p>${rawLink("LAZR")}`;
}

export async function replay(revise: Revision) {
  const [first,second] = await Promise.all([read<Trial>("/experiment.json"),read<Trial>("/follow-up.json")]);
  const saved = new Map<string,Company>();
  const load = async (ticker: string) => {
    const {company} = await read<{company: Company}>("/snapshot/" + ticker + ".json");
    saved.set(ticker,company);
    return company;
  };
  const [cls,mercury] = await Promise.all([load("CLS"),load("MRCY")]);
  const luminar = await read<{company: Company; mentions:{mentions:{name:string;sentences:{text:string}[]}[]}}>("/snapshot/LAZR.json");
  saved.set("LAZR",luminar.company);
  const notice = luminar.mentions.mentions.find(m => m.name === "Celestica")!.sentences[0].text;
  const run = second.companies.find(c => c.ticker === "LAZR")!.briefs.v1;
  const sentence = run.text.match(/it has used contract manufacturing \(Celestica\)[^.]+\./)?.[0];
  if (!sentence) throw new Error("Missing Luminar recording.");
  $("luminar-note").innerHTML = `<summary>Claude’s draft</summary>${luminarContext(sentence)}`;
  showInspection(cls,mercury,first,second,revise,luminar.company,notice,sentence);
  const records = [...first.companies,...second.companies];
  await Promise.all(records.filter(c=>!saved.has(c.ticker)).map(c=>load(c.ticker)));
  for (const batch of [first,second]) {
    const b = document.createElement("button");
    b.textContent = shortDate(batch.ranAt).split(",")[0] + (batch === first ? " · ATS" : " · Celestica + 2");
    b.onclick = () => {
      $("sets").querySelectorAll("button").forEach(btn => btn.setAttribute("aria-pressed",String(btn === b)));
      results(batch,saved,batch === second);
    };
    $("sets").append(b);
  }
  $("sets").querySelector("button")!.click();
}
