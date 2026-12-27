/** node scripts/browser-cache.ts — live HF check, up to two tokenizers and two 64 MiB ranges. */
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { files, repository, revision } from "../reader/browser/weights.ts";

const [tokenizer, shard] = files;
const base = `https://huggingface.co/${repository}/resolve/${revision}/`;
const bundle = await build({
  stdin: {
    resolveDir: import.meta.dirname,
    contents: `
      import { openWeights, bytesOnDisk, clearDisk } from "../reader/browser/cache.ts";
      onmessage = async ({data}) => {
        try {
          if (data === "zero") {
            Object.defineProperty(navigator.storage, "estimate", {
              value: async () => ({ quota: 0, usage: 0 }),
            });
          }
          if (data === "clear") await clearDisk();
          if (data === "size" || data === "clear") return postMessage(await bytesOnDisk());
          await openWeights((phase, done) => {
            if (phase === "download" && done > ${tokenizer.size}) postMessage(done);
          }, data === "missing" ? [] : undefined);
          throw Error("Unexpected full checkpoint");
        } catch (err) { postMessage(err.name + ": " + err.message); }
      };
    `,
  },
  bundle: true,
  write: false,
});
const server = createServer((req, res) => {
  if (req.url === "/cache.js")
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle.outputFiles[0].contents);
  else res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>");
});
const browser = await chromium.launch();
try {
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const origin = `http://127.0.0.1:${addr.port}`;
  const page = await browser.newPage();
  await page.goto(origin);
  const run = (command: "download" | "missing" | "size" | "clear" | "zero") =>
    page.evaluate(
      (command) =>
        new Promise<number | string>((resolve, reject) => {
          const worker = new Worker("/cache.js");
          const timer = setTimeout(() => {
            worker.terminate();
            reject(Error(`Timed out: ${command}`));
          }, 120000);
          worker.onerror = (e) => {
            clearTimeout(timer);
            worker.terminate();
            reject(Error(e.message));
          };
          worker.onmessage = ({ data }) => {
            clearTimeout(timer);
            worker.terminate();
            resolve(data);
          };
          worker.postMessage(command);
        }),
      command,
    );

  // Pass allowed requests through unchanged. Block retries, full shards and extra ranges.
  let tokenizerRequests = 0;
  const ranges: string[] = [];
  const span = 64 * 1024 * 1024;
  let expected = "";
  let rejectRange = "";
  let ignored = 0;
  let ignoreFirst = false;
  let rejected = 0;
  await page.route(`${base}**`, (route) => {
    const req = route.request();
    if (req.url() === base + tokenizer.name && ++tokenizerRequests === 1) return route.continue();
    const range = req.headers().range;
    if (ignoreFirst && req.url() === base + shard.name && range === `bytes=0-${span - 1}`) {
      ignored++;
      return route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": "*" },
        body: "x",
      });
    }
    if (req.url() === base + shard.name && range && range === rejectRange) {
      rejected++;
      return route.fulfill({
        status: 206,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-expose-headers": "Content-Range",
          "content-range": `bytes 0-0/${shard.size}`,
        },
        body: "x",
      });
    }
    if (req.url() === base + shard.name && range && range === expected) {
      ranges.push(range);
      expected = "";
      return route.continue();
    }
    return route.abort();
  });
  assert.equal(await run("missing"), `Error: Missing or incomplete: ${tokenizer.name}`);
  assert.match(String(await run("zero")), /^Error: Insufficient browser storage/);
  assert.equal(tokenizerRequests, 0);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: 1024 * 1024 });
  // Chromium can mask the real quota in estimate() and enforce it only on write.
  const quota = String(await run("download"));
  assert.match(quota, /^(Error: Insufficient browser storage|QuotaExceededError:)/);
  assert.equal(await run("clear"), 0);
  tokenizerRequests = 0;
  await cdp.send("Storage.overrideQuotaForOrigin", { origin });
  console.log("Missing file and insufficient storage checks passed:", quota);

  // An HTTP 200 on the first range must not start saving a whole shard.
  ignoreFirst = true;
  assert.match(String(await run("download")), /ignored the byte range/);
  assert.equal(ignored, 3);
  assert.equal(await run("size"), tokenizer.size);
  ignoreFirst = false;

  let offset = 0;
  for (let i = 0; i < 2; i++) {
    expected = `bytes=${offset}-${offset + span - 1}`;
    const progress = await run("download");
    assert(typeof progress === "number", String(progress));
    assert(progress > tokenizer.size + offset);
    assert.equal(ranges.length, i + 1);
    const persisted = await run("size");
    assert(typeof persisted === "number" && persisted >= progress);
    offset = persisted - tokenizer.size;
    assert(offset < shard.size);
    console.log(ranges[i], "persisted shard bytes:", offset);
    if (i === 0) {
      // No network: reject every retry and confirm the next run can resume.
      rejectRange = `bytes=${offset}-${offset + span - 1}`;
      assert.equal(await run("download"), "Error: Checkpoint range mismatch");
      assert.equal(rejected, 3);
      assert.equal(await run("size"), persisted);
      rejectRange = "";
    }
  }
  assert.equal(tokenizerRequests, 1);
  assert.equal(await run("clear"), 0);
  assert.equal(await run("size"), 0);
  console.log("Resume and removal passed");
} finally {
  server.close();
  await browser.close();
}
