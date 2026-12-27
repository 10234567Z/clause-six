import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { replay, serialize } from "../../scripts/analysis.ts";
import { sha } from "../../scripts/infer.ts";
import { assess } from "../../src/reading/protocol.ts";
import { publishedRows } from "../../scripts/traces.ts";

test("an altered token log probability fails the archived trace fingerprint", () => {
  const rows = publishedRows("stress");
  assert.ok(rows[0].reads[0].logprobs[0] < 0);
  rows[0].reads[0].logprobs[0] = 0;
  const bytes = Buffer.from(rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  assert.throws(() => publishedRows("stress", bytes), /fingerprint mismatch/);
});

test("the table benchmark preserves shared errors, low coverage and the stronger matched baseline", () => {
  const { data, tables, extra } = replay(["public"]);
  assert.equal(
    sha(serialize(data)),
    "cb8abf1aa9cd40bba3bf6820ad4a9e8774d6f6fd0fd4da1a855b977ddaee5b95",
  );
  const fact = tables.fact!;
  assert.deepEqual(
    fact.scores.slice(0, 4).map((r) => [r.accepted, r.errors]),
    [
      [52, 15],
      [46, 14],
      [25, 3],
      [2, 0],
    ],
  );
  assert.equal(fact.budget[0].rankedErrors, 10);
  assert.deepEqual(extra.pairs![1].opposite, { total: 15, bothAccepted: 10, bothCorrect: 4 });
  const { trueFirst, opposite, positionCorrect, truth } = extra.claims!;
  assert.deepEqual([trueFirst, opposite, positionCorrect], [15, 15, 41]);
  assert.deepEqual(
    Object.values(truth).map((rows) =>
      rows.slice(0, 4).map(({ total, accepted, errors }) => [total, accepted, errors]),
    ),
    [
      [
        [23, 23, 2],
        [23, 22, 1],
        [23, 17, 0],
        [23, 2, 0],
      ],
      [
        [29, 29, 13],
        [29, 24, 13],
        [29, 8, 3],
        [29, 0, 0],
      ],
    ],
  );
  assert.equal(truth.false[3].accuracy, null);
  const num = tables.number!;
  assert.deepEqual(num.scores[1].failures, ["number-009", "number-013", "number-017"]);
  assert.deepEqual(
    num.scores.slice(0, 4).map((r) => [r.accepted, r.errors]),
    [
      [18, 9],
      [12, 3],
      [6, 0],
      [3, 0],
    ],
  );
  assert.equal(num.scores[3].review, 16);
  assert.equal(num.scores[3].abstain, 1);
  assert.equal(num.scores.at(-1)!.accuracy, null);
});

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
  const { scores, examples, budget, traces } = tables.rupees!;
  assert.equal(scores.length, 7);
  for (const row of scores) {
    assert.equal(row.total, examples.length);
    assert.equal(row.accepted + row.review + row.abstain, row.total);
    assert.equal(row.failures.length, row.errors);
    const failures = examples.filter((item, index) => {
      const { task, erased, details } = traces[index];
      const read = (i: 0 | 1) => ({ ...details[i], text: item.raw[i], margin: item.margins[i] });
      const verdict = assess(task, [read(0), read(1)], row.gate);
      return verdict.status === "accept" && (erased || verdict.answer !== item.expected);
    });
    assert.deepEqual(
      failures.map((item) => item.id),
      row.failures,
    );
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
