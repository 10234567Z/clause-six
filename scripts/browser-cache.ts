/** node scripts/browser-cache.ts [--local] — up to two tokenizers and two 64 MiB ranges. */
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { files, repository, revision } from "../reader/browser/weights.ts";

const [tokenizer, shard] = files;
const base = `https://huggingface.co/${repository}/resolve/${revision}/`;
const local = process.argv[2] === "--local";
assert(process.argv.length === (local ? 3 : 2), "Usage: node scripts/browser-cache.ts [--local]");
console.log(local ? "Local verified files (no CDN test)" : "Live Hugging Face");

async function verified(entry: typeof tokenizer | typeof shard) {
  const file = await open(join(homedir(), ".cache/clause-six-model", entry.name), "r");
  try {
    assert.equal((await file.stat()).size, entry.size, entry.name);
    const hash = createHash("sha256");
    for await (const bytes of file.createReadStream({ autoClose: false })) hash.update(bytes);
    assert.equal(hash.digest("hex"), entry.sha, `SHA-256 mismatch: ${entry.name}`);
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}
await using tokenizerFile = local ? await verified(tokenizer) : null;
await using shardFile = local ? await verified(shard) : null;
const prefix = `/${randomUUID()}/`;
const bundle = await build({
  stdin: {
    resolveDir: import.meta.dirname,
    contents: `
      import { openWeights, bytesOnDisk, clearDisk } from "../reader/browser/cache.ts";
      import { createSHA256 } from "hash-wasm";
      if (${local}) {
        const request = self.fetch.bind(self);
        self.fetch = (url, options) => request(url.replace("${base}", "${prefix}"), options);
      }
      onmessage = async ({data}) => {
        try {
          if (data === "zero") {
            Object.defineProperty(navigator.storage, "estimate", {
              value: async () => ({ quota: 0, usage: 0 }),
            });
          }
          if (data === "clear") await clearDisk();
          if (data === "size" || data === "clear") return postMessage(await bytesOnDisk());
          if (data === "digest") {
            const root = await navigator.storage.getDirectory();
            const dir = await root.getDirectoryHandle("clause-six-${revision.slice(0, 12)}");
            const file = await (await dir.getFileHandle("${shard.name}")).getFile();
            const hash = await createSHA256();
            hash.init();
            for await (const bytes of file.stream()) hash.update(bytes);
            return postMessage(hash.digest("hex"));
          }
          await openWeights((phase, done) => {
            if (phase === "download" && done > ${tokenizer.size}) postMessage(done);
          }, data === "missing" ? [] : undefined, data === "download" || data === "zero");
          throw Error("Unexpected full checkpoint");
        } catch (err) { postMessage(err.name + ": " + err.message); }
      };
    `,
  },
  bundle: true,
  write: false,
});
const server = createServer((req, res) => {
  if (req.url === "/cache.js") {
    if (local) res.setHeader("Content-Security-Policy", "connect-src 'self'");
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle.outputFiles[0].contents);
  } else if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>");
  } else if (tokenizerFile && req.url === prefix + tokenizer.name && !req.headers.range) {
    res.writeHead(200, { "Content-Length": tokenizer.size });
    tokenizerFile.createReadStream({ start: 0, autoClose: false }).pipe(res);
  } else if (shardFile && req.url === prefix + shard.name) {
    const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    const start = Number(match?.[1]);
    const end = Number(match?.[2]);
    if (!(start <= end && end < shard.size && end - start + 1 === span)) {
      res.writeHead(416).end();
      return;
    }
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${shard.size}`,
      "Content-Length": span,
    });
    shardFile.createReadStream({ start, end, autoClose: false }).pipe(res);
  } else res.writeHead(404).end();
});
const span = 64 * 1024 * 1024;
const browser = await chromium.launch();
try {
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const origin = `http://127.0.0.1:${addr.port}`;
  const page = await browser.newPage();
  page.on("response", (response) => {
    if (response.status() >= 400)
      console.error(
        new URL(response.url()).hostname,
        response.status(),
        response.request().headers().range,
      );
  });
  await page.goto(origin);
  const run = (command: "download" | "verify" | "missing" | "size" | "clear" | "zero" | "digest") =>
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
  let unexpectedRequests = 0;
  const ranges: string[] = [];
  let expected = "";
  let rejectRange = "";
  let ignored = 0;
  let ignoreFirst = false;
  let rejected = 0;
  const source = local ? origin + prefix : base;
  await page.route(`${source}**`, (route) => {
    const req = route.request();
    if (req.url() === source + tokenizer.name && ++tokenizerRequests === 1) return route.continue();
    const range = req.headers().range;
    if (ignoreFirst && req.url() === source + shard.name && range === `bytes=0-${span - 1}`) {
      ignored++;
      return route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": "*" },
        body: "x",
      });
    }
    if (req.url() === source + shard.name && range && range === rejectRange) {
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
    if (req.url() === source + shard.name && range && range === expected) {
      ranges.push(range);
      expected = "";
      return route.continue();
    }
    unexpectedRequests++;
    return route.abort();
  });
  assert.equal(await run("missing"), `Error: Missing or incomplete: ${tokenizer.name}`);
  assert.match(String(await run("verify")), /cached model is missing or incomplete/);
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
    // Termination is asynchronous. Only retry a transient exclusive handle lock.
    let verify = await run("verify");
    for (
      let attempt = 0;
      attempt < 20 && String(verify).startsWith("Error: The model files are locked.");
      attempt++
    ) {
      await delay(100);
      verify = await run("verify");
    }
    assert.match(String(verify), /cached model is missing or incomplete/);
    const persisted = await run("size");
    assert(typeof persisted === "number" && persisted >= progress);
    assert(persisted <= tokenizer.size + offset + span);
    offset = persisted - tokenizer.size;
    assert(offset < shard.size);
    console.log(ranges[i], "persisted shard bytes:", offset);
    if (shardFile) {
      const hash = createHash("sha256");
      for await (const bytes of shardFile.createReadStream({
        start: 0,
        end: offset - 1,
        autoClose: false,
      }))
        hash.update(bytes);
      assert.equal(await run("digest"), hash.digest("hex"));
    }
    assert.match(String(await run("verify")), /cached model is missing or incomplete/);
    assert.equal(await run("size"), persisted);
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
  assert.equal(unexpectedRequests, 0);
  console.log("Resume and removal passed");
} finally {
  server.close();
  await browser.close();
}
