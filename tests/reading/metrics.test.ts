import assert from "node:assert/strict";
import test from "node:test";
import { metrics } from "../../scripts/scoring.ts";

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
