// Verify the exact out/ used for deployment. Discover links locally only:
// never crawl the remote response, external citations or model downloads.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { extname, join } from "node:path";

const out = join(import.meta.dirname, "../out");
const pages = new URL("https://10234567z.github.io/clause-six/");
const routes = ["", "case/", "review/", "report/", "evaluation/"];
const hasFilm = existsSync(join(out, "demo/index.html"));
if (hasFilm) routes.push("demo/");
const film = "film/clause-six.mp4";
const required = [
  ...routes.map((route) => `${route}index.html`),
  ...(hasFilm ? [film, "film/clause-six.vtt", "film/poster.webp", "clause-six.pdf"] : []),
  "mark.svg",
  "works.svg",
  "stress/work-02-clean.png",
  "stress/work-02-stress.png",
  "licenses/notices.txt",
  "licenses/polyfills.txt",
  "licenses/liberation-sans-1.07.4-source.tar.gz",
  "cpu/read.js",
  "cpu/simd.wasm",
  "cpu/fused.wasm",
  "pdf/pdf.worker.min.mjs",
];
const js = ["application/javascript", "text/javascript"];
const types = {
  ".html": ["text/html"],
  ".js": js,
  ".mjs": js,
  ".css": ["text/css"],
  ".wasm": ["application/wasm"],
  ".woff2": ["font/woff2", "application/font-woff2"],
  ".bcmap": ["application/octet-stream"],
  ".icc": ["application/octet-stream", "application/vnd.iccprofile"],
  ".pfb": ["application/octet-stream", "application/x-font-type1"],
  ".ttf": ["font/ttf", "application/x-font-ttf", "application/octet-stream"],
  "": ["text/plain", "application/octet-stream"],
  ".svg": ["image/svg+xml"],
  ".png": ["image/png"],
  ".pdf": ["application/pdf"],
  ".mp4": ["video/mp4"],
  ".vtt": ["text/vtt"],
  ".webp": ["image/webp"],
  ".txt": ["text/plain"],
  ".gz": ["application/gzip", "application/x-gzip", "application/octet-stream"],
};

function destination(args) {
  if (!args.length) return pages;
  const usage = "Usage: node scripts/check-live.mjs [--base http://127.0.0.1:4173/clause-six/]";
  if (args.length !== 2 || args[0] !== "--base" || !URL.canParse(args[1])) throw Error(usage);
  const base = new URL(args[1]);
  if (base.href === pages.href) return pages;
  if (
    !["http:", "https:"].includes(base.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw Error(`Expected a loopback URL without credentials, query or fragment. ${usage}`);
  }
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return base;
}

function manifest() {
  const files = new Set(required);
  const errors = [];
  // The PDF parser and fingerprint fallback load only after picking a file.
  // Include lazy chunks, navigation payloads and the worker's resources even
  // when no initial document links to them. Only allow known release paths.
  const chunk = /^_next\/static\/(?:[\w-]+\/)*[\w.-]+\.(?:js|css|woff2)$/;
  const resource =
    /^pdf\/(?:cmaps|iccs|standard_fonts|wasm)\/(?:LICENSE(?:_\w+)?|[\w.-]+\.(?:bcmap|icc|pfb|ttf|wasm|js))$/;
  const navigation = /^(?:(?:case|review|report|evaluation|demo)\/)?(?:index|__next\.[\w.-]+)\.txt$/;
  for (const file of readdirSync(out, { recursive: true })) {
    if (chunk.test(file) || resource.test(file) || navigation.test(file)) files.add(file);
  }
  // Set iteration also visits newly discovered stylesheets and their font URLs.
  for (const file of files) {
    const path = join(out, file);
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (!info?.isFile() || !info.size) {
      errors.push(`Missing, empty or non-regular: out/${file}`);
      continue;
    }
    const html = file.endsWith(".html");
    if (!html && !file.endsWith(".css")) continue;
    const text = readFileSync(path, "utf8");
    const links = html
      ? text
          .replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, "<script$1>")
          .matchAll(/\s(?:href|src|poster)=["']([^"']*)["']/gi)
      : text.matchAll(/url\(["']?([^"')]+)["']?\)/gi);
    for (const [, raw] of links) {
      const url = URL.parse(raw.replaceAll("&amp;", "&"), new URL(file, pages));
      if (url && url.origin !== pages.origin) continue;
      if (!url?.pathname.startsWith(pages.pathname) || url.username || url.password) {
        errors.push(`Invalid or out-of-scope link in out/${file}`);
        continue;
      }
      const target = url.pathname.slice(pages.pathname.length);
      if (routes.includes(target) || files.has(target)) continue;
      if (chunk.test(target)) {
        files.add(target);
      } else {
        errors.push(`Unexpected local link in out/${file}; run npm run check:pages`);
      }
    }
  }
  if (errors.length) throw Error(`Incomplete Pages export:\n${errors.join("\n")}`);
  return [...files];
}

async function compare(base, file, seek = false) {
  const local = await open(join(out, file));
  const controller = new AbortController();
  try {
    const { size } = await local.stat();
    const start = seek ? Math.floor(size / 2) : 0;
    const end = seek ? Math.min(size - 1, start + 1023) : size - 1;
    const response = await fetch(new URL(file.replace(/index\.html$/, ""), base), {
      headers: seek ? { Range: `bytes=${start}-${end}` } : {},
      redirect: "manual",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
    });
    const status = seek ? 206 : 200;
    if (response.status !== status) throw Error(`HTTP ${response.status}; expected ${status}`);
    const expected = types[extname(file)];
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!expected.includes(type)) throw Error(`Wrong Content-Type; expected ${expected.join(" or ")}`);
    if (seek && response.headers.get("content-range") !== `bytes ${start}-${end}/${size}`) {
      throw Error(`Expected Content-Range: bytes ${start}-${end}/${size}`);
    }
    // Compare decoded bytes as they arrive, including one full pass over the film.
    let offset = start;
    for await (const chunk of response.body) {
      if (offset + chunk.length > end + 1) throw Error("Response longer than expected");
      const buffer = Buffer.allocUnsafe(chunk.length);
      const { bytesRead } = await local.read(buffer, 0, chunk.length, offset);
      if (bytesRead !== chunk.length || !buffer.equals(chunk)) {
        throw Error(`Bytes differ from out/${file} in block starting at ${offset}`);
      }
      offset += chunk.length;
    }
    if (offset !== end + 1) throw Error(`Short response: expected ${end - start + 1} bytes`);
  } finally {
    controller.abort();
    await local.close();
  }
}

async function check() {
  const base = destination(process.argv.slice(2));
  const files = manifest();
  const count = files.length;
  const errors = [];
  async function worker() {
    while (files.length) {
      const file = files.shift();
      let seek = false;
      try {
        await compare(base, file);
        if (file === film) {
          seek = true;
          await compare(base, file, true);
        }
      } catch (error) {
        const reason = error.cause?.code ?? error.message;
        errors.push(`${file}${seek ? " (seek)" : ""}: ${reason}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (errors.length) throw Error(`Published release differs from out/:\n${errors.join("\n")}`);
  console.log(
    `Verified ${routes.length} routes, ${count - routes.length} assets${hasFilm ? " and film seeking" : ""}.`,
  );
}

check().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
