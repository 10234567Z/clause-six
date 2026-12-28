import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Reply } from "../../reader/browser/messages.ts";
import { totalBytes } from "../../reader/browser/weights.ts";
import { sha } from "../../scripts/infer.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { assess } from "../../src/reading/protocol.ts";

function archive(name: string) {
  const bytes = readFileSync(`evidence/browser/${name}`);
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").trimEnd().split("\n");
  assert.deepEqual(
    manifest.filter((line) => line.endsWith(`  browser/${name}`)),
    [`${sha(bytes)}  browser/${name}`],
  );
  return bytes.toString();
}

function checkReplies(raw: string) {
  const [ready, ...results]: Reply[] = JSON.parse(raw);
  assert.deepEqual(ready, { kind: "ready", kernel: "fused" });
  const fields = sourceTraces().filter((r) => r.selection.record === "molvan");
  assert.deepEqual(
    fields.map((f) => f.id),
    ["molvan-value", "molvan-completion"],
  );
  assert.equal(results.length, fields.length);
  return results.map((row, i) => {
    assert(row.kind === "result");
    assert.equal(row.prefixCached, i === 1);
    assert.equal(row.rgbSha256, "a89cd376a0c20cbaddfed2b8b2e7097299869009684ba2a94ac5267eda401b35");
    assert.equal(row.pairs.length, 1);
    const [pair] = row.pairs;
    const field = fields[i];
    assert.deepEqual(
      pair.map((r) => r.text),
      field.reads.map((r) => r.text),
    );
    const reading = assess(field.task, pair);
    assert.equal(reading.status, "accept");
    assert.equal(reading.answer, field.checked);
    assert(row.seconds >= pair[0].seconds + pair[1].seconds);
    for (const r of pair) {
      assert(r.seconds > 0 && r.tokens > 0 && !r.truncated);
      assert(r.margins && r.margins.length === r.tokens);
      assert.equal(r.margin, Math.min(...r.margins));
      assert(r.margins.every((m) => Number.isFinite(m) && m >= 0));
    }
    return {
      seconds: row.seconds,
      answers: pair.map(({ seconds: _, ...answer }) => answer),
    };
  });
}

test("the Chromium worker trace matches the supplied PNG and checked filing fields", () => {
  const log = archive("selected.txt");
  const array = archive("selected.json");
  assert(log.includes(`verify 0 ${totalBytes} ${totalBytes} 34s\nvision 0 1 25 36s\n`));
  assert.equal(log.slice(log.indexOf("\n[\n") + 1, log.indexOf("\n]\n") + 3), array);
  const fields = checkReplies(array);
  assert.equal(fields.reduce((total, field) => total + field.seconds, 0).toFixed(3), "1035.213");
});

test("a full OPFS download gives the same tokens and gaps, reopens and clears offline", () => {
  const log = archive("download.txt");
  const start = log.indexOf("\n[\n");
  const end = log.indexOf("\n]\n", start);
  assert(start > 0 && end > start);
  const progress = log.slice(0, start).split("\n");
  assert.equal(progress[0], "Chromium disk cache · 161.0.8219.4");
  const get = progress.indexOf(`download 0 ${totalBytes} ${totalBytes} 518s`);
  const verify = progress.indexOf(`verify 0 ${totalBytes} ${totalBytes} 526s`);
  assert(get > 0 && verify > get && progress[verify + 1].startsWith("vision "));
  const fields = checkReplies(log.slice(start + 1, end + 2));
  assert.equal(fields.reduce((total, field) => total + field.seconds, 0).toFixed(3), "479.888");
  assert.deepEqual(
    fields.map((field) => field.answers),
    checkReplies(archive("selected.json")).map((field) => field.answers),
  );
  assert(log.endsWith(`Reopened and verified ${totalBytes} bytes offline; removed browser cache.\n`));
});
