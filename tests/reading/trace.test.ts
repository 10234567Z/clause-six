import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { inputsFor, trace } from "../../scripts/traces.ts";
import { lines, type RecordRow } from "../../scripts/infer.ts";
import { decisionStudy, type Trial, type Label } from "../../scripts/scoring.ts";

// Scorer unit tests only. Never write inference outputs into the repository or evaluation directory.
const inputs = inputsFor("evaluation", "stress");
const labels = lines<Label>(readFileSync("evaluation/stress/labels.jsonl", "utf8"));
function fixtures(correct: boolean): Trial[] {
  return inputs.map((r, i) => {
    const label = labels[i];
    const a = {
      text: correct ? label.answer : "unknown",
      tokens: 1,
      seconds: 0,
      margin: 3,
      margins: [3],
      logprobs: [-0.1],
      truncated: false,
      prefixCached: false,
    };
    return { ...r, label, reads: [a, { ...a, prefixCached: true }] };
  });
}

test("trace validation binds the exact prompt, token count, truncation and per-token scores", () => {
  const expected = inputs[0];
  const row: RecordRow = fixtures(false)[0];
  trace(row, expected);
  row.reads[0].seconds = 1.001;
  trace(row, expected);
  assert.throws(() => trace({ ...row, promptHash: inputs[1].sha256 }, expected));
  assert.throws(() => trace({ ...row, id: inputs[1].id }, expected));
  assert.throws(() => trace(row, expected, expected.sha256));
  for (const change of [
    { tokens: 0 },
    { seconds: -0.001 },
    { seconds: 0.00049 },
    { seconds: 1e306 },
    { seconds: Number.MAX_SAFE_INTEGER },
    { logprobs: [NaN] },
    { logprobs: [0.01] },
    { logprobs: [0] }, // A gap of 3 cannot give probability 1.
    { logprobs: [-10] }, // Even 100,277 runners-up at that gap would be insufficient.
    { margin: 1 },
    { truncated: true },
    { prefixCached: false },
    { tokens: 0, margin: null, logprobs: [], margins: [] },
  ]) {
    assert.throws(() =>
      trace({ ...row, reads: [row.reads[0], { ...row.reads[1], ...change }] }, expected),
    );
  }
});

test("a tied token cannot claim more than half the probability; validate each token independently", () => {
  const row: RecordRow = fixtures(false)[0];
  const first = row.reads[0];
  Object.assign(first, { tokens: 2, margin: 0, margins: [0, 3], logprobs: [-Math.log(2), -0.1] });
  trace(row, inputs[0]);
  first.logprobs[0] = -0.6;
  assert.throws(() => trace(row, inputs[0]), /Bad trace/);
  first.logprobs = [-Math.log(100278), -0.1];
  trace(row, inputs[0]);
  first.logprobs[1] = 0;
  assert.throws(() => trace(row, inputs[0]), /Bad trace/);
});

test("a matching guess behind an erased cell remains unsupported", () => {
  const outcome = decisionStudy(fixtures(true)).at(-1)!;
  assert.equal(outcome.total, 368);
  assert.equal(outcome.checks, 0);
  assert.equal(outcome.afterMatches, 368);
  assert.equal(outcome.unsupported, 21);
  assert.equal(outcome.afterSupportedCorrect, 347);
});

test("all-open decisions show the ID tie break in both directions and the order average", () => {
  for (const outcome of decisionStudy(fixtures(false)).filter((d) => d.targeted)) {
    assert.equal(outcome.accepted, 0);
    assert.equal(outcome.checkAll, 928);
    assert.equal(outcome.checks, 712);
    assert.equal(outcome.randomChecks, 806);
    assert.equal(outcome.reversedChecks, 888);
    assert.equal(outcome.afterSupportedCorrect, 368);
  }
});
