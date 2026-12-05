import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";
import { InputError } from "./invoice.mts";
import { scenario } from "./examples.mts";

const asset = (name: string) => readFileSync(new URL("./web/" + name, import.meta.url), "utf8");
const pages = new Map([
  ["/", ["text/html", asset("index.html")]],
  ["/style.css", ["text/css", asset("style.css")]],
  ["/app.js", ["text/javascript", stripTypeScriptTypes(asset("app.mts"))]],
]);

function reply(res: ServerResponse, status: number, type: string, body: string, close = false) {
  res.writeHead(status, {
    "Content-Type": type + "; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    ...(close ? { Connection: "close" } : {}),
  });
  res.end(body);
}

function json(res: ServerResponse, status: number, value: unknown, close = false) {
  reply(res, status, "application/json", JSON.stringify(value), close);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const host = req.headers.host ?? "";
  if (!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host)) {
    return json(res, 403, { error: "Open FeeTrace on localhost." }, true);
  }
  if (req.method === "GET") {
    if (req.url === "/api/demo") return json(res, 200, scenario());
    if (req.url === "/health") return json(res, 200, { ok: true });
    const route = pages.get(req.url ?? "");
    if (route) return reply(res, 200, ...route as [string, string]);
  }
  if (req.method !== "POST" || req.url !== "/api/invoice") {
    return json(res, 404, { error: "That route does not exist." });
  }
  if (!/^application\/json(?:;|$)/.test(req.headers["content-type"] ?? "")) {
    return json(res, 415, { error: "Send application/json." }, true);
  }
  const length = req.headers["content-length"];
  if (!length || !/^\d{1,4}$/.test(length) || Number(length) > 1024) {
    return json(res, 413, { error: "Send up to 1 KiB of invoice settings." }, true);
  }
  let raw = "";
  req.setEncoding("utf8");
  for await (const chunk of req) raw += chunk;
  const config = JSON.parse(raw);
  if (config === null || typeof config !== "object" || Array.isArray(config) ||
      Object.keys(config).some(key => key !== "scenario" && key !== "close")) {
    throw new InputError("Use a scenario and optional close date.");
  }
  return json(res, 200, scenario(config.scenario, config.close));
}

export function createDemoServer() {
  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      if (error instanceof SyntaxError || error instanceof InputError) {
        json(res, 400, { error: error instanceof InputError ? error.message : "Send valid JSON." });
        return;
      }
      console.error(error);
      json(res, 500, { error: "The request could not be replayed." });
    });
  });
  server.requestTimeout = 6000;
  server.headersTimeout = 6000;
  server.timeout = 8000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 8173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("Enter a port from 1 to 65535.");
    process.exitCode = 1;
  } else {
    const server = createDemoServer();
    server.listen(port, "127.0.0.1", () => console.log("FeeTrace on http://127.0.0.1:" + port));
  }
}
