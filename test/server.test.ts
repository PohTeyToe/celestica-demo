// Starts the real MCP server over stdio and calls its tools the way Claude Code does.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const server = spawn(process.execPath, [fileURLToPath(new URL("../src/server.ts", import.meta.url))], { stdio: ["pipe", "pipe", "inherit"] });
let buffer = "";
const waiting = new Map<number, (msg: any) => void>();
server.stdout.on("data", (d) => {
  buffer += d;
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const msg = JSON.parse(buffer.slice(0, i));
    buffer = buffer.slice(i + 1);
    waiting.get(msg.id)?.(msg);
  }
});
let nextId = 1;
const send = (method: string, params?: unknown) => new Promise<any>((resolve) => {
  const id = nextId++;
  waiting.set(id, resolve);
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const call = async (name: string, args: unknown) => (await send("tools/call", { name, arguments: args })).result;

afterAll(() => server.kill());

describe("sec-filings MCP server", () => {
  it("lists its three tools", async () => {
    await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const { result } = await send("tools/list");
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["get_filing_excerpt", "get_financials", "list_companies"]);
  });

  it("returns filtered figures with a citation string for each", async () => {
    const res = await call("get_financials", { ticker: "enph", metrics: ["revenue"], years: [2025] });
    const body = JSON.parse(res.content[0].text);
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({ fiscalYear: 2025, valueUSD: 1472985000, citation: "[FY2025, us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax, 0001463101-26-000013]" });
  });

  it("returns a readable error for an unknown ticker", async () => {
    const res = await call("get_filing_excerpt", { ticker: "ZZZZ" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Known: ENPH, MRCY, FORM, RMD");
  });
});
