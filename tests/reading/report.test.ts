import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { replay, serialize } from "../../scripts/analysis.ts";
import { sha } from "../../scripts/infer.ts";

test("the shared report reproduces the entire first stress sweep and decision study", () => {
  const { data, tables, extra } = replay(["stress"]);
  assert.equal(
    sha(readFileSync("evidence/stress/predictions.jsonl")),
    "b01b1230ce8a196da595b746d6050ef62979dc2d22c923aad08ec510aa1b15df",
  );
  assert.equal(
    sha(serialize(data)),
    "3fe582c221818db85a056d98d27a858feed3c759e58e01480fcc8a856521a755",
  );
  assert.deepEqual(Object.keys(tables), ["rupees"]);
  const { scores, examples, budget } = tables.rupees!;
  assert.equal(scores.length, 7);
  for (const row of scores) {
    assert.equal(row.total, examples.length);
    assert.equal(row.accepted + row.review + row.abstain, row.total);
    assert.equal(row.failures.length, row.errors);
    if (row.gate === "direct") continue;
    const control = budget.find((item) => item.gate === row.gate)!;
    assert.equal(control.accepted, row.accepted);
    assert.equal(control.failures.length, control.rankedErrors);
  }
  const [direct, agreement, fixed, stopped, retrospective] = extra.decisions!;
  assert.equal(direct.failures.length, 8);
  assert.ok(direct.failures.every((id) => id.split("+").includes("work-02-stress")));
  assert.equal(agreement.checks, retrospective.checkAll);
  assert.equal(fixed.checks, stopped.checkAll);
  assert.equal(stopped.accuracy, null);
  assert.equal(stopped.randomChecks, 806);
  assert.equal(retrospective.randomChecks, 150.5);
});
