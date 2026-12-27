import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Reply } from "../../reader/browser/messages.ts";
import { sha } from "../../scripts/infer.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { assess } from "../../src/reading/protocol.ts";

test("the Chromium worker trace matches the supplied PNG and checked filing fields", () => {
  const bytes = readFileSync("evidence/browser/selected.json");
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").trimEnd().split("\n");
  assert.ok(manifest.includes(`${sha(bytes)}  browser/selected.json`));
  const [ready, ...results]: Reply[] = JSON.parse(bytes.toString());
  assert.deepEqual(ready, { kind: "ready", kernel: "fused" });
  const fields = sourceTraces().filter((r) => r.selection.record === "molvan");
  assert.deepEqual(
    fields.map((f) => f.id),
    ["molvan-value", "molvan-completion"],
  );
  assert.equal(results.length, fields.length);
  for (const [i, row] of results.entries()) {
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
    assert.equal(assess(field.task, pair).answer, field.checked);
    assert(row.seconds >= pair[0].seconds + pair[1].seconds);
    for (const r of pair) {
      assert(r.seconds > 0 && r.tokens > 0 && !r.truncated);
      assert(r.margins && r.margins.length === r.tokens);
      assert.equal(r.margin, Math.min(...r.margins));
      assert(r.margins.every((m) => Number.isFinite(m) && m >= 0));
    }
  }
});
