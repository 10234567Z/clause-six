import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lines } from "../../scripts/infer.ts";
import { inputsFor } from "../../scripts/traces.ts";
import { filingLabels, referenceFile, trials } from "../../scripts/trials.ts";
import { field, filingPairs, sweep, type Label } from "../../scripts/scoring.ts";
import { fieldGap } from "../../src/reading/protocol.ts";

test("the scorer rejects changes to any frozen answer file or benchmark prompt register", () => {
  for (const name of [
    "stress/labels.jsonl",
    "holdout/labels.jsonl",
    "filing/labels.csv",
    "dates/labels.csv",
    "public/sample.json",
    "chart/labels.jsonl",
    "public/prompts.json",
    "chart/prompts.json",
  ] as const) {
    const text = referenceFile(name);
    const changed = text.replace(/\d/, (d) => (d === "0" ? "1" : "0"));
    assert.notEqual(changed, text);
    assert.throws(() => referenceFile(name, changed), /Frozen reference mismatch/);
  }
});

test("filing labels exclude the case, covering both questions on each remaining crop", () => {
  const labels = filingLabels();
  const inputs = inputsFor("evaluation", "filing");
  assert.equal(labels.length, 44);
  assert.deepEqual(
    labels.map((l) => l.id),
    inputs.map((f) => f.id),
  );
  assert(!labels.some((l) => l.group === "filing-04"));
  const cases = inputsFor("evaluation", "records");
  assert(!inputs.some((f) => cases.some((c) => f.sha256 === c.sha256)));
  const example = inputs.map((f, i) => {
    const answer = {
      text: labels[i].answer,
      tokens: 2,
      seconds: 1,
      margin: 1,
      truncated: false,
      prefixCached: false,
      margins: [1, 1],
      logprobs: [-0.5, -0.4],
    };
    return {
      ...f,
      label: labels[i],
      reads: [answer, { ...answer, prefixCached: true }] as [typeof answer, typeof answer],
    };
  });
  example[1].reads[1].text = "2000";
  example[6].reads[0].text = example[6].reads[1].text = "unknown";
  example[10].reads[0].text = example[10].reads[1].text = "1.00";
  const [direct, matched] = filingPairs(example);
  assert.equal(direct.seconds, 44);
  assert.equal(matched.gate, 0);
  assert.equal(matched.seconds, 88);
  assert.equal(matched.total, 22);
  assert.equal(matched.accepted, 20);
  assert.equal(matched.review, 1);
  assert.equal(matched.abstain, 1);
  assert.deepEqual(matched.failures, [labels[10].group]);
  assert.equal(matched.accuracy, 0.95);
  assert.throws(() => filingPairs(example.slice(1)));
});

test("every new gross value and image is disjoint from the development set", () => {
  const holdout = inputsFor("evaluation", "holdout");
  const labels = lines<Label>(readFileSync("evaluation/holdout/labels.jsonl", "utf8"));
  const development = trials("evidence", "stress");
  assert.equal(new Set(labels.map((l) => l.answer)).size, 32);
  assert.equal(labels.filter((l) => l.occluded).length, 2);
  assert.deepEqual(
    labels.map((l) => l.id),
    holdout.map((f) => f.id),
  );
  assert(
    !holdout.some((f, i) =>
      development.some((d) => d.sha256 === f.sha256 || d.label.answer === labels[i].answer),
    ),
  );
});

test("the first stress run keeps both the development finding and the zero-coverage gap rule", () => {
  const items = trials("evidence", "stress");
  const results = sweep(items);
  assert.equal(results[0].wrong, 4);
  assert.equal(results[1].accepted, 26);
  assert.equal(results[1].errors, 0);
  assert.equal(results.find((d) => d.gate === 2)?.accepted, 0);
  assert.equal(items.filter((i) => field(i, fieldGap(i.task)).answer).length, 26);
});
