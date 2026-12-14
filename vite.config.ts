// Vite builds the page into dist/. Locally, /api/* runs the same route files Vercel deploys.
import { defineConfig, type Connect, type Plugin } from "vite";
import { GET as company } from "./api/company.ts";
import { POST as mcp } from "./api/mcp.ts";
import { GET as mentions } from "./api/mentions.ts";

const routes: Record<string, (r: Request) => Promise<Response>> = { "/api/company": company, "/api/mentions": mentions, "/api/mcp": mcp };

const api: Connect.NextHandleFunction = async (req, res, next) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const route = routes[url.pathname];
  if (!route) return next();
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
  const out = await route(new Request(url, { method: req.method, headers, body }));
  res.statusCode = out.status;
  out.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await out.arrayBuffer()));
};

const localApi: Plugin = {
  name: "local-api",
  configureServer: (s) => void s.middlewares.use(api),
  configurePreviewServer: (s) => void s.middlewares.use(api),
};

export default defineConfig({
  plugins: [localApi],
  build: { outDir: "dist", emptyOutDir: true },
});
