// Runs the brief agent offline through the Claude Code CLI and saves what it wrote and every tool call.
// v1: no tools, memory only. v2: only the sec-filings MCP tools, every figure cited.
// Run: node scripts/run-agent.ts [TICKER ...]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataset } from "../src/data.ts";

const MODEL = "claude-sonnet-5-5";
const root = fileURLToPath(new URL("..", import.meta.url));
const template = readFileSync(join(root, "agent/account-brief.md"), "utf8");

const VERSION_NOTES = {
  v1: "You have no tools. Write the brief from what you already know.",
  v2: [
    "Get every figure from the sec-filings tools (list_companies, get_financials, get_filing_excerpt). Do not use figures from memory.",
    "After each figure, paste the citation string the tool returned for it. For a computed figure (growth, margin, share of revenue), paste the citation of every figure you used.",
    "Base 'What they do' on get_filing_excerpt and cite it.",
    "If a figure is not in the tool data, write 'not in the filing data'.",
  ].join("\n"),
} as const;
type Version = keyof typeof VERSION_NOTES;

type ToolCall = { id: string; tool: string; input: unknown; output?: string; isError?: boolean };

function runClaude(prompt: string, version: Version, cwd: string, mcpConfig: string): Promise<{ text: string; calls: ToolCall[]; model: string; turns: number; durationMs: number }> {
  const args = ["-p", "--model", MODEL, "--output-format", "stream-json", "--verbose", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence"];
  if (version === "v2") args.push("--mcp-config", mcpConfig, "--allowedTools", "mcp__sec-filings");
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let buf = "";
    let err = "";
    child.stdout.on("data", (d) => (buf += d));
    child.stderr.on("data", (d) => (err += d));
    child.stdin.end(prompt);
    child.on("close", (code) => {
      const calls: ToolCall[] = [];
      let text = "", model = "", turns = 0, durationMs = 0;
      for (const line of buf.split("\n")) {
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.type === "system" && ev.subtype === "init") model = ev.model;
        if (ev.type === "assistant") {
          for (const b of ev.message.content) if (b.type === "tool_use") calls.push({ id: b.id, tool: b.name.replace("mcp__sec-filings__", ""), input: b.input });
        }
        if (ev.type === "user" && Array.isArray(ev.message?.content)) {
          for (const b of ev.message.content) {
            if (b.type !== "tool_result") continue;
            const call = calls.find((c) => c.id === b.tool_use_id);
            if (!call) continue;
            call.output = typeof b.content === "string" ? b.content : b.content.map((x: { text?: string }) => x.text ?? "").join("\n");
            call.isError = Boolean(b.is_error);
          }
        }
        if (ev.type === "result") {
          if (ev.is_error) return reject(new Error(`claude error: ${ev.result}`));
          text = ev.result; turns = ev.num_turns; durationMs = ev.duration_ms;
        }
      }
      if (code !== 0 || !text) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      resolve({ text: text.trim() + "\n", calls, model, turns, durationMs });
    });
  });
}

const ds = loadDataset();
const wanted = process.argv.slice(2).map((t) => t.toUpperCase());
const companies = ds.companies.filter((c) => wanted.length === 0 || wanted.includes(c.ticker));

// Run from an empty temp folder so no project files or instructions reach the agent.
const cwd = mkdtempSync(join(tmpdir(), "brief-agent-"));
const mcpConfig = join(cwd, "mcp.json");
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { "sec-filings": { command: "node", args: [join(root, "src/server.ts")] } } }));

mkdirSync(join(root, "runs"), { recursive: true });
const manifestPath = join(root, "runs/manifest.json");
let manifest: Record<string, unknown>[] = [];
try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { /* first run */ }

try {
  const jobs = companies.flatMap((c) => (["v1", "v2"] as Version[]).map((v) => ({ c, v })));
  await Promise.all(jobs.map(async ({ c, v }) => {
    const prompt = template.replaceAll("{{NAME}}", c.name).replaceAll("{{TICKER}}", c.ticker).replaceAll("{{MARKET}}", c.market) + "\n" + VERSION_NOTES[v] + "\n";
    const startedAt = new Date().toISOString();
    const r = await runClaude(prompt, v, cwd, mcpConfig);
    const dir = join(root, "runs", c.ticker);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${v}.md`), r.text);
    if (v === "v2") writeFileSync(join(dir, "v2.tool-calls.json"), JSON.stringify(r.calls.map(({ id, ...rest }) => rest), null, 2) + "\n");
    manifest = manifest.filter((m) => !(m.ticker === c.ticker && m.version === v));
    manifest.push({ ticker: c.ticker, version: v, model: r.model, startedAt, durationMs: r.durationMs, turns: r.turns, toolCalls: r.calls.length, prompt });
    console.log(`${c.ticker} ${v}: ${r.calls.length} tool calls, ${r.turns} turns, ${(r.durationMs / 1000).toFixed(0)}s`);
  }));
} finally {
  manifest.sort((a, b) => `${a.ticker}${a.version}`.localeCompare(`${b.ticker}${b.version}`));
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  rmSync(cwd, { recursive: true, force: true });
}
