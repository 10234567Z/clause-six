import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { sha, type RecordRow } from "../../scripts/infer.ts";
import { grid } from "../../scripts/scoring.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { assess } from "../../src/reading/protocol.ts";

function archived(name: string) {
  const path = `recheck/${name}`;
  const bytes = readFileSync(`evidence/${path}`);
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").split("\n");
  assert.deepEqual(
    manifest.filter((line) => line.endsWith(`  ${path}`)),
    [`${sha(bytes)}  ${path}`],
  );
  return bytes;
}

function compare(original: Pick<RecordRow, "task" | "reads">, repeat: typeof original) {
  assert.equal(repeat.task, original.task);
  for (const [i, a] of original.reads.entries()) {
    const b = repeat.reads[i];
    for (const key of ["text", "tokens", "truncated"] as const) assert.equal(b[key], a[key]);
  }
  for (const rule of grid)
    assert.deepEqual(
      assess(repeat.task, repeat.reads, rule),
      assess(original.task, original.reads, rule),
    );
}

test("a fresh native run repeats all 28 case answers, including the missing zero", () => {
  archived("records/predictions.jsonl");
  const before = sourceTraces();
  const after = sourceTraces("evidence/recheck/records");
  assert.equal(after.length, 14);
  const delta = { margins: 0, logprobs: 0 };
  let tokens = 0;
  for (const [i, field] of after.entries()) {
    compare(before[i], field);
    assert.deepEqual(field.assessment, before[i].assessment);
    assert.equal(field.matches, before[i].matches);
    for (const [j, r] of field.reads.entries()) {
      tokens += r.tokens;
      for (const key of ["margins", "logprobs"] as const)
        for (const [k, score] of r[key].entries())
          delta[key] = Math.max(delta[key], Math.abs(score - before[i].reads[j][key][k]));
    }
  }
  assert.equal(after.filter((r) => r.matches).length, 8);
  assert.equal(after.filter((r) => r.assessment.status === "review").length, 6);
  assert.equal(after[11].id, "january-three");
  assert.deepEqual(
    after[11].reads.map((r) => r.text),
    ["240000", "24,00,000/-"],
  );
  assert.equal(after[11].assessment.reason, "disagree");
  assert.equal(tokens, 103);
  assert.equal(delta.margins.toPrecision(3), "0.00000125");
  assert.equal(delta.logprobs.toPrecision(3), "4.05e-8");
  // These are the two archived measurements. New runs need not match their timing.
  const ms = (rows: typeof after) =>
    rows.flatMap((r) => r.reads).reduce((total, r) => total + Math.round(r.seconds * 1000), 0);
  assert.deepEqual([ms(before), ms(after)], [677231, 3615026]);
});
