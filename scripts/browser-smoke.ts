/** Run the issued browser bundle in Chromium. No exported site or server-side inference needed.
 * Usage after npm run assets: node scripts/browser-smoke.ts /private/records [--download]
 */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { files } from "../reader/browser/weights.ts";
import { verifyInputs } from "./infer.ts";
import { frozen } from "./traces.ts";
import { assess } from "../src/reading/protocol.ts";
import { sourceTraces } from "./source-traces.ts";
import type { Reply } from "../reader/browser/messages.ts";

const [dir, flag] = process.argv.slice(2);
if (!dir || (flag && flag !== "--download"))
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
const browser = await chromium.launch();
try {
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const page = await browser.newPage();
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
            if (r.phase !== phase || r.done === r.total)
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
          reports.push(r);
          if (r.kind === "ready" || (r.kind === "result" && reports.length === 2)) {
            const field = fields[reports.length - 1];
            worker.postMessage({ kind: "read", width, height, rgba, fields: [field] });
          } else if (r.kind === "result") {
            worker.terminate();
            resolve(reports);
          }
        };
        worker.postMessage({ kind: "init", ...(selected.length ? { files: selected } : {}) });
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
} finally {
  server.close();
  await browser.close();
}
