// Serve dist/<target>/ on every port the "local" target names, the way GitHub Pages
// serves it: static files, Access-Control-Allow-Origin: * on every GET, no cookies.
//
// Usage: node tools/serve.mjs [--root dist/local] [--log requests.jsonl]
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".hocon": "text/plain; charset=utf-8",
};

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const root = path.resolve(ROOT, option("--root", "dist/local"));
const log = option("--log", "");
const config = JSON.parse(await readFile(path.join(ROOT, "candid.config.json"), "utf8"));
const origins = { home: config.targets.local.home, ...config.targets.local.origins };
const ports = [...new Set(Object.values(origins).map((o) => Number(new URL(o).port)))];

/**
 * Answer one request with a file from the served folder.
 *
 * :param request: The incoming request.
 * :param response: The response to write.
 */
async function handle(request, response) {
  const url = new URL(request.url, "http://localhost");
  let file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) {
      if (!url.pathname.endsWith("/")) { response.writeHead(301, { Location: `${url.pathname}/` }).end(); return; }
      file = path.join(file, "index.html");
    }
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
    response.end(request.method === "HEAD" ? undefined : body);
    record(request, url, 200);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" }).end("Not found");
    record(request, url, 404);
  }
}

/**
 * Add one line to the request log, when --log was given.
 */
function record(request, url, status) {
  if (!log) return;
  appendFileSync(log, `${JSON.stringify({ port: request.socket.localPort, method: request.method, path: url.pathname, status, origin: request.headers.origin || "", authorization: !!request.headers.authorization })}\n`);
}

for (const port of ports) createServer(handle).listen(port, "127.0.0.1");
console.log(`Serving ${path.relative(ROOT, root)} on ports ${ports.join(", ")}.`);
for (const [name, origin] of Object.entries(origins)) console.log(`  ${name}: ${name === "home" ? origin : `${origin}/${name}/`}`);
