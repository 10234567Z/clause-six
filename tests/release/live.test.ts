import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import test from "node:test";

test("live release verification stays inside the local export", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "clause-six-live-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, "scripts/check-live.mjs");
  await mkdir(dirname(script));
  await copyFile(new URL("../../scripts/check-live.mjs", import.meta.url), script);
  const files = new Map<string, string>();
  const html = `<a href="https://example.invalid/model">External</a>
    <a href="/clause-six/review/?file=january#content">Review</a>
    <script src="/clause-six/_next/static/chunks/app.js?probe=hidden"></script>
    <link href="/clause-six/_next/static/css/app.css" rel="stylesheet">`;
  for (const route of [
    "",
    "case/",
    "review/",
    "report/",
    "evaluation/",
    "demo/",
    "404/",
    "_not-found/",
  ]) {
    files.set(`${route}index.html`, html);
  }
  files.set("404.html", html);
  files.set("_not-found/index.txt", "missing");
  files.set("_not-found/__next._not-found.__PAGE__.txt", "navigation");
  files.set("_next/static/chunks/app.js", "script");
  files.set("_next/static/chunks/deferred.js", "lazy");
  files.set("review/__next.review.__PAGE__.txt", "navigation");
  files.set("report/__next.report.__PAGE__.txt", "navigation");
  files.set("_next/static/css/app.css", "a{src:url(../media/font.woff2)}");
  files.set("_next/static/media/font.woff2", "font");
  const film = "film/clause-six.mp4";
  files.set(film, "0123456789");
  for (const file of [
    "film/clause-six.vtt",
    "film/poster.webp",
    "clause-six.pdf",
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
    "pdf/wasm/openjpeg.wasm",
    "pdf/wasm/LICENSE_OPENJPEG",
    "pdf/cmaps/78-EUC-H.bcmap",
    "pdf/standard_fonts/LiberationSans-Regular.ttf",
    "pdf/standard_fonts/FoxitFixed.pfb",
    "pdf/iccs/CGATS001Compat-v2-micro.icc",
  ]) {
    files.set(file, file);
  }
  for (const [file, data] of files) {
    const path = join(root, "out", file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript",
    ".mjs": "text/javascript",
    ".wasm": "application/wasm",
    ".css": "text/css",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".pfb": "application/x-font-type1",
    ".icc": "application/vnd.iccprofile",
    ".bcmap": "application/octet-stream",
    "": "text/plain",
    ".mp4": "video/mp4",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".vtt": "text/vtt",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".txt": "text/plain",
    ".gz": "application/gzip",
  };
  const requests: string[] = [];
  let broken = false;
  const server = createServer((req, res) => {
    const url = req.url!;
    requests.push(url);
    const file = url.replace(/^\/clause-six\//, "") + (url.endsWith("/") ? "index.html" : "");
    const body = files.get(file);
    if (!body) return res.writeHead(404).end();
    res.setHeader("Content-Type", types[extname(file)]);
    if (broken) {
      if (file === "case/index.html") return res.writeHead(302, { Location: "/hidden" }).end();
      if (file === "404.html" || file === "_not-found/index.txt") return res.end("bad");
      if (file === "cpu/simd.wasm") res.setHeader("Content-Type", "text/html");
      if (file.endsWith(".bcmap")) return res.end("x");
      if (file.endsWith("/deferred.js")) return res.writeHead(404).end();
      if (file.endsWith(".woff2")) return res.end("stale".slice(0, 4));
    }
    if (file === film && req.headers.range === "bytes=5-9") {
      res.writeHead(206, { "Content-Range": "bytes 5-9/10" });
      return res.end(broken ? "01234" : "56789");
    }
    res.end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === "object");
  const args = [script, "--base", `http://127.0.0.1:${address.port}/clause-six/`];
  async function run(code: number, extra: string[] = []) {
    const child = spawn(process.execPath, [...args, ...extra], { timeout: 10_000 });
    let output = "";
    child.stderr.on("data", (chunk) => (output += chunk));
    const [status] = await once(child, "close");
    assert.equal(status, code, output);
    return output;
  }
  await run(0);
  assert.equal(requests.length, files.size + 1);
  const receipt = join(root, "receipt.json");
  const options = ["--manifest", receipt];
  const sha = (data: string) => createHash("sha256").update(data).digest("hex");
  const sha256 = Object.fromEntries([...files].map(([file, data]) => [file, sha(data)]));
  sha256[".nojekyll"] = sha("");
  await writeFile(receipt, JSON.stringify({ sha256 }));
  await writeFile(join(root, "out/.nojekyll"), "");
  requests.length = 0;
  await run(0, options);
  assert.equal(requests.length, files.size + 1);
  assert.doesNotMatch(requests.join(" "), /nojekyll/);
  requests.length = 0;
  for (const change of [
    { "../private/hidden": sha("") },
    { ".nojekyll": sha("changed") },
    { "404/index.html": undefined },
  ]) {
    await writeFile(receipt, JSON.stringify({ sha256: { ...sha256, ...change } }));
    assert.match(await run(1, options), /Staged file list differs/);
  }
  sha256[film] = sha("wrong");
  await writeFile(receipt, JSON.stringify({ sha256 }));
  assert.match(await run(1, options), /Staged bytes differ from out\/film/);
  await writeFile(join(root, "out/private.txt"), "unused");
  assert.match(await run(1), /Unexpected file in out/);
  await rm(join(root, "out/private.txt"));
  assert.deepEqual(requests, []);

  // Even a pre-film export with no links to the demo must fail before HTTP.
  const demo = ["demo/index.html", film, "film/clause-six.vtt", "film/poster.webp", "clause-six.pdf"];
  for (const file of demo) await rm(join(root, "out", file));
  const missingDemo = await run(1);
  assert.deepEqual(requests, []);
  for (const file of demo) {
    assert.ok(missingDemo.includes(`Missing, empty or non-regular: out/${file}`), missingDemo);
    await writeFile(join(root, "out", file), files.get(file)!);
  }

  broken = true;
  const errors = await run(1);
  assert.match(errors, /case\/index.html: HTTP 302/);
  assert.match(errors, /404.html: Bytes differ/);
  assert.match(errors, /_not-found\/index.txt: Bytes differ/);
  assert.match(errors, /simd.wasm: Wrong Content-Type/);
  assert.match(errors, /78-EUC-H.bcmap: Bytes differ/);
  assert.match(errors, /deferred.js: HTTP 404/);
  assert.match(errors, /font.woff2: Bytes differ/);
  assert.match(errors, /mp4 \(seek\): Bytes differ/);
  assert.doesNotMatch(requests.join(" "), /hidden|\?/);

  requests.length = 0;
  await rm(join(root, "out/evaluation/index.html"));
  await writeFile(join(root, "out/index.html"), `<a href="/clause-six/private/hidden">`);
  const incomplete = await run(1);
  assert.match(incomplete, /Missing.*evaluation\/index.html/);
  assert.match(incomplete, /Unexpected local link/);
  assert.doesNotMatch(incomplete, /hidden/);
  assert.deepEqual(requests, []);
  const invalid = spawnSync(process.execPath, [script, "--base", "http://hidden@localhost/"]);
  assert.equal(invalid.status, 1);
  assert.doesNotMatch(invalid.stderr.toString(), /hidden/);
});
