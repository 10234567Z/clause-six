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
  ".ttf": "font/ttf",
  ".pfb": "application/x-font-type1",
  ".icc": "application/vnd.iccprofile",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".vtt": "text/vtt; charset=utf-8",
  ".pdf": "application/pdf",
  ".gz": "application/gzip",
};

/** A single byte range covers native mobile playback, timeline seeks and
 * PDF viewers. Ignore unsupported multi-part requests and send the document. */
function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!m || (!m[1] && !m[2])) return;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return null;
  return { start, end };
}

const server = createServer(async (req, res) => {
  const missing = () => res.writeHead(404).end();
  try {
    if (req.method !== "GET" && req.method !== "HEAD")
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (!path.startsWith(prefix)) return missing();
    const file = await realpath(
      join(root, path.slice(prefix.length), path.endsWith("/") ? "index.html" : ""),
    );
    if (!file.startsWith(root + sep)) return missing();
    const info = await stat(file);
    if (!info.isFile()) return missing();
    const range = byteRange(req.headers.range, info.size);
    res.setHeader("Accept-Ranges", "bytes");
    if (range === null) return res.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    if (range) {
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${info.size}`);
    }
    res.setHeader("Content-Length", range ? range.end - range.start + 1 : info.size);
    res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(file, range);
    res.once("close", () => stream.destroy());
    stream.on("error", () => res.destroy()).pipe(res);
  } catch {
    missing();
  }
});
server.listen(Number(process.env.PORT ?? 4173), "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}${prefix}`);
});
