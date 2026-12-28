import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

test("the Pages preview supports seeking, suffix ranges and caption downloads", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "clause-six-preview-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "out/film"), { recursive: true });
  await writeFile(join(dir, "out/index.html"), "<!doctype html>");
  const media = Buffer.from([0, 255, 1, 254, 2, 253, 3, 252]);
  for (const path of ["film/clause-six.mp4", "clause-six.pdf"]) {
    await writeFile(join(dir, "out", path), media);
  }
  const captions = "WEBVTT\n\n00:00.000 --> 00:01.000\n₹24 lakh\n";
  await writeFile(join(dir, "out/film/clause-six.vtt"), captions);

  const server = spawn(process.execPath, [resolve("scripts/serve.mjs")], {
    cwd: dir,
    env: { ...process.env, PORT: "0" },
    timeout: 30_000,
  });
  const closed = once(server, "close");
  t.after(async () => {
    server.kill();
    await closed;
  });
  const output = createInterface({ input: server.stdout });
  const { value: base } = await output[Symbol.asyncIterator]().next();
  assert.ok(base);
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/clause-six\/$/);
  const mp4 = `${base}film/clause-six.mp4`;
  const head = await fetch(mp4, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), "video/mp4");
  assert.equal(head.headers.get("content-length"), "8");
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(head.body, null);

  for (const [spec, first, last] of [
    ["0-1", 0, 1],
    ["4-4", 4, 4],
    ["1-", 1, 7],
    ["5-99", 5, 7],
    ["-3", 5, 7],
    ["-10", 0, 7],
  ] as const) {
    const response = await fetch(mp4, { headers: { Range: `bytes=${spec}` } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-range"), `bytes ${first}-${last}/8`);
    assert.equal(response.headers.get("content-length"), String(last - first + 1));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), media.subarray(first, last + 1));
  }
  for (const spec of ["8-", "4-3", "-0"]) {
    const response = await fetch(mp4, { headers: { Range: `bytes=${spec}` } });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get("content-range"), "bytes */8");
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
  const full = await fetch(mp4, { headers: { Range: "bytes=0-1,6-7" } });
  assert.equal(full.status, 200);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), media);
  const pdf = await fetch(`${base}clause-six.pdf`, { headers: { Range: "bytes=-2" } });
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), media.subarray(6));
  const vtt = await fetch(`${base}film/clause-six.vtt`);
  assert.match(vtt.headers.get("content-type")!, /^text\/vtt; charset=utf-8$/);
  assert.equal(await vtt.text(), captions);
});
