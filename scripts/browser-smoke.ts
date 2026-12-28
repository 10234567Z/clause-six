/** Run the issued browser bundle in Chromium. No exported site or server-side inference needed.
 * Usage after npm run assets: node scripts/browser-smoke.ts /private/records [--download]
 */
import { chromium, type Page } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { files, totalBytes } from "../reader/browser/weights.ts";
import { privateDirectory, verifyInputs } from "./infer.ts";
import { frozen } from "./traces.ts";
import { assess } from "../src/reading/protocol.ts";
import { sourceTraces } from "./source-traces.ts";
import type { Reply } from "../reader/browser/messages.ts";

const [dir, flag, ...extra] = process.argv.slice(2);
if (!dir || extra.length || (flag && flag !== "--download"))
  throw Error("Usage: node scripts/browser-smoke.ts /private/records [--download]");
const [value, year] = verifyInputs(dir, frozen.records);
assert.equal(value.id, "molvan-value");
assert.equal(year.id, "molvan-completion");
const server = createServer((req, res) => {
  const path = req.url ?? "";
  if (path === "/") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><title>Local reader check</title><input multiple type=file>");
  } else if (["/read.js", "/simd.wasm", "/fused.wasm", "/crop.png"].includes(path)) {
    res.writeHead(200, {
      "Content-Type": path.endsWith(".js")
        ? "text/javascript"
        : path.endsWith(".wasm")
          ? "application/wasm"
          : "image/png",
    });
    res.end(readFileSync(path === "/crop.png" ? resolve(dir, value.image) : "public/cpu" + path));
  } else res.writeHead(404).end();
});
// Playwright's usual private context can report 10 GiB in estimate() while
// enforcing a much smaller in-memory quota. Use an empty, disposable profile
// on disk for the full OPFS path. Never open a personal browser profile.
function temporaryProfile() {
  const cache = resolve(homedir(), ".cache");
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  return mkdtempSync(resolve(privateDirectory(cache), "clause-six-chromium-"));
}

async function checkCache(page: Page) {
  const attempts: string[] = [];
  await page.route("https://**/*", (route) => {
    attempts.push(new URL(route.request().url()).hostname);
    return route.abort();
  });
  const result = await page.evaluate(
    (total) =>
      new Promise<string>((resolve, reject) => {
        const worker = new Worker("/read.js");
        const stop = (message: string) => {
          worker.terminate();
          reject(Error(message));
        };
        const timer = setTimeout(() => stop("Cache verification timed out"), 300_000);
        let verified = 0;
        let ready = false;
        worker.onerror = (e) => stop(e.message);
        worker.onmessage = (event: MessageEvent<Reply>) => {
          const r = event.data;
          if (r.kind === "failure") return stop(r.reason);
          if (r.kind === "progress") {
            if (r.phase !== "verify") return stop("Expected offline verification only");
            verified = r.done;
          } else if (r.kind === "size" && !ready) {
            if (r.bytes !== total) return stop(`Expected a complete cache, got ${r.bytes} bytes`);
            worker.postMessage({ kind: "init" });
          } else if (r.kind === "ready") {
            if (verified !== total) return stop("Missing verification progress");
            ready = true;
            worker.postMessage({ kind: "remove" });
          } else if (r.kind === "removal") {
            if (r.error || r.ready || r.bytes !== 0) return stop("Removal did not clear the cache");
            worker.postMessage({ kind: "size" });
          } else if (r.kind === "size" && ready && r.bytes === 0) {
            clearTimeout(timer);
            worker.terminate();
            resolve(`Reopened and verified ${verified} bytes offline; removed browser cache.`);
          } else stop("Unexpected cache reply");
        };
        worker.postMessage({ kind: "size" });
      }),
    totalBytes,
  );
  assert.deepEqual(attempts, []);
  console.log(result);
}

const profile = flag ? temporaryProfile() : null;
let browser;
try {
  browser = profile
    ? await chromium.launchPersistentContext(profile, { serviceWorkers: "block" })
    : await chromium.launch();
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const page = await browser.newPage();
  console.log(
    `Chromium ${profile ? "disk cache" : "selected files"} · ${page.context().browser()?.version()}`,
  );
  page.on("console", (m) => console.error(m.text().slice(0, 170)));
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(`http://127.0.0.1:${addr.port}/`);
  if (!flag)
    await page
      .locator("input")
      .setInputFiles(files.map((f) => resolve(homedir(), ".cache/clause-six-model", f.name)));
  const result = await page.evaluate(
    async (fields) => {
      const image = await createImageBitmap(await (await fetch("/crop.png")).blob());
      const { width, height } = image;
      const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const selected = Array.from(document.querySelector("input")!.files!);
      const worker = new Worker("/read.js");
      const reports: Reply[] = [];
      const t = performance.now();
      let phase = "";
      return new Promise<Reply[]>((resolve, reject) => {
        worker.onerror = (e) => reject(Error(e.message));
        worker.onmessage = (event: MessageEvent<Reply>) => {
          const r = event.data;
          if (r.kind === "progress") {
            if (r.phase !== phase || r.done === r.total || r.phase === "decode")
              console.log(
                r.phase,
                r.index,
                r.done,
                r.total,
                Math.round((performance.now() - t) / 1000) + "s",
              );
            phase = r.phase;
            return;
          }
          if (r.kind === "failure") return reject(Error(r.reason));
          if (r.kind === "removal") {
            if (r.error || !r.ready || r.bytes !== 0 || !selected.length || reports.length !== 2)
              return reject(Error("Cache removal interrupted the selected-file reader"));
          } else {
            reports.push(r);
            if (r.kind === "result" && reports.length === 2 && selected.length) {
              // The browser context is disposable. Removing its OPFS cache
              // must preserve the selected-file reader and the image prefix.
              worker.postMessage({ kind: "remove" });
              return;
            }
          }
          if (r.kind === "ready" || reports.length === 2) {
            const field = fields[reports.length - 1];
            worker.postMessage({ kind: "read", width, height, rgba, fields: [field] });
          } else if (r.kind === "result") {
            worker.terminate();
            resolve(reports);
          }
        };
        worker.postMessage({
          kind: "init",
          ...(selected.length ? { files: selected } : { download: true }),
        });
      });
    },
    [value, year].map(({ question, task }) => ({ question, task })),
  );
  // Preserve diagnostics even if a real model answer fails the check.
  console.log(JSON.stringify(result, null, 2));
  const reference = sourceTraces();
  assert.equal(result.length, 3);
  assert.equal(result[0].kind, "ready");
  for (const [i, r] of result.slice(1).entries()) {
    assert.equal(r.kind, "result");
    assert.equal(r.prefixCached, !!i);
    // Pillow 13.0.0 378×378 bilinear resize of this pinned region, packed RGB.
    assert.equal(r.rgbSha256, "a89cd376a0c20cbaddfed2b8b2e7097299869009684ba2a94ac5267eda401b35");
    assert.equal(r.pairs.length, 1);
    for (const v of r.pairs[0]) {
      assert.equal(v.tokens, v.margins?.length);
      assert.equal(v.margin, v.tokens ? Math.min(...v.margins!) : null);
      assert(v.margins?.every((m) => Number.isFinite(m) && m >= 0));
    }
    const item = [value, year][i];
    const { checked, reads } = reference.find((row) => row.id === item.id)!;
    const proposal = assess(item.task, r.pairs[0]);
    console.log(item.id, { browser: proposal.answer, native: reads.map((v) => v.text), checked });
    assert.equal(proposal.status, "accept", `${item.id}: reading requires a person`);
    assert.equal(proposal.answer, checked, `${item.id}: browser disagrees with the printed field`);
  }
  if (profile) await checkCache(page);
} finally {
  server.close();
  await browser?.close();
  if (profile) rmSync(profile, { recursive: true, force: true });
}
