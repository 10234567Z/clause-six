// Serve the Pages export at its real subpath, including Next's route payloads.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { extname, join, sep } from "node:path";

const root = await realpath("out");
await access(join(root, "index.html"));
const prefix = "/clause-six/";
const types = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
};

createServer(async (req, res) => {
  const missing = () => res.writeHead(404).end();
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (!path.startsWith(prefix)) return missing();
    const file = await realpath(
      join(root, path.slice(prefix.length), path.endsWith("/") ? "index.html" : ""),
    );
    if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) return missing();
    res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
    createReadStream(file).on("error", missing).pipe(res);
  } catch {
    missing();
  }
}).listen(4173, "127.0.0.1");
