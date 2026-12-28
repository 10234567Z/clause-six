import assert from "node:assert/strict";
import test from "node:test";
import { metrics, equalBudget, type Trial } from "../../scripts/scoring.ts";

test("wrong and unsupported acceptance count once; abstention stays in manual load", () => {
  const m = metrics([
    { status: "accept", wrong: true, unsupported: true },
    { status: "accept", wrong: false, unsupported: false },
    { status: "review", wrong: false, unsupported: false },
    { status: "abstain", wrong: false, unsupported: false },
  ]);
  assert.deepEqual(m, {
    total: 4,
    accepted: 2,
    wrong: 1,
    unsupported: 1,
    errors: 1,
    review: 1,
    abstain: 1,
    numericalAccuracy: 0.5,
    accuracy: 0.5,
    coverage: 0.5,
    reviewShare: 0.25,
    manualShare: 0.5,
  });
});

test("with no accepted answers accuracy is undefined", () => {
  const m = metrics([{ status: "abstain", wrong: false, unsupported: false }]);
  assert.equal(m.accuracy, null);
  assert.equal(m.numericalAccuracy, null);
  assert.equal(m.coverage, 0);
  assert.equal(m.manualShare, 1);
});

test("a lucky unsupported answer raises numerical accuracy only", () => {
  const m = metrics([{ status: "accept", wrong: false, unsupported: true }]);
  assert.equal(m.numericalAccuracy, 1);
  assert.equal(m.accuracy, 0);
});

test("matching the queue skips unusable readings, breaks ties stably and includes unsupported guesses", () => {
  function item(id: string, margin: number, text: string, other: string, erased = false): Trial {
    const base = {
      margin,
      seconds: 1,
      tokens: 1,
      truncated: false,
      prefixCached: false,
      margins: [margin],
      logprobs: [-1],
    };
    return {
      id,
      task: "rupees",
      sha256: "",
      promptHash: "",
      label: { id, group: id, answer: "100", occluded: erased },
      reads: [
        { ...base, text },
        { ...base, text: other, prefixCached: true },
      ],
    };
  }
  const rows = [
    item("empty", 7, "unknown", "100"),
    item("first", 3, "100", "200", true),
    item("wrong", 2, "300", "100"),
    item("tie", 2, "100", "100"),
    item("last", 0.5, "100", "100"),
  ];
  const comparison = equalBudget(rows);
  assert.deepEqual(comparison[0], {
    gate: 0,
    accepted: 2,
    errors: 0,
    rankedErrors: 2,
    rankedAccuracy: 0,
    randomErrors: 1,
    failures: ["first", "wrong"],
  });
  assert.deepEqual(comparison[2], {
    gate: 2,
    accepted: 1,
    errors: 0,
    rankedErrors: 1,
    rankedAccuracy: 0,
    randomErrors: 0.5,
    failures: ["first"],
  });
  assert.equal(comparison[3].rankedAccuracy, null);
  assert.equal(equalBudget(rows.slice(0, 1))[0].randomErrors, 0);
  assert.equal(rows[0].id, "empty");

  // The alternative ranking averages emitted tokens, ignoring the second
  // prompt. A sum would incorrectly demote the longer "last" response.
  Object.assign(rows.at(-1)!.reads[0], {
    tokens: 3,
    margins: [0.5, 1.2, 1.1],
    logprobs: [-0.5, -0.7, -0.6],
  });
  rows.at(-1)!.reads[1].logprobs = [-8];
  const alternate = equalBudget(rows, "meanLogprob");
  assert.deepEqual(alternate[0].failures, ["first"]);
  assert.deepEqual(alternate[2].failures, []);
  assert.deepEqual(
    alternate.map(({ gate, accepted, errors, randomErrors }) => [gate, accepted, errors, randomErrors]),
    comparison.map(({ gate, accepted, errors, randomErrors }) => [
      gate,
      accepted,
      errors,
      randomErrors,
    ]),
  );
  assert.deepEqual(equalBudget(rows), comparison);
});
