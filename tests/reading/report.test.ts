import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { replay, serialize } from "../../scripts/analysis.ts";
import { lines, sha, type RecordRow } from "../../scripts/infer.ts";
import { assess } from "../../src/reading/protocol.ts";
import { inputsFor, publishedRows, trace } from "../../scripts/traces.ts";
import { trials } from "../../scripts/trials.ts";

test("the independent spot run has the same answers despite small changes in token gaps", () => {
  const path = "recheck/spot-work-02-stress.jsonl";
  const bytes = readFileSync(`evidence/${path}`);
  assert.ok(
    readFileSync("evidence/SHA256SUMS", "utf8")
      .split("\n")
      .includes(`${sha(bytes)}  ${path}`),
  );
  const rows = lines<RecordRow>(bytes.toString());
  assert.equal(rows.length, 1);
  const fresh = rows[0];
  const original = publishedRows("stress")[7];
  assert.equal(original.id, "work-02-stress");
  trace(fresh, inputsFor("evaluation", "stress")[7]);
  const changes = fresh.reads.flatMap((r, i) => {
    assert.equal(r.text, original.reads[i].text);
    assert.equal(r.tokens, original.reads[i].tokens);
    return r.margins.map((gap, j) => Math.abs(gap - original.reads[i].margins[j]));
  });
  assert.equal(changes.length, 8);
  assert.equal(Math.max(...changes).toPrecision(3), "0.00000137");
  for (const gate of ["direct", 0, 1, 2, 3, 4, 5] as const) {
    assert.deepEqual(
      assess(fresh.task, fresh.reads, gate),
      assess(original.task, original.reads, gate),
    );
  }
});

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

test("ChartQA preserves the shared one-year errors, abstentions and matched manual counts", () => {
  const { data, tables, extra } = replay(["chart"]);
  assert.equal(
    sha(serialize(data)),
    "c971b3547223f38709a55462f0e311ab29a4c769a82e426d766874cdfcaef0ca",
  );
  const { scores, budget, examples } = tables.chart!;
  assert.deepEqual(
    scores.map((r) => [r.accepted, r.errors, r.review, r.abstain]),
    [
      [25, 8, 0, 3],
      [22, 7, 4, 2],
      [10, 0, 16, 2],
      [6, 0, 20, 2],
      [4, 0, 22, 2],
      [1, 0, 25, 2],
      [0, 0, 26, 2],
    ],
  );
  const { year, quantity } = extra.chartGroups!;
  assert.deepEqual(year[1].failures, ["chart-0730", "chart-0744", "chart-0752", "chart-0898"]);
  for (const id of year[1].failures) {
    const { expected, raw } = examples.find((e) => e.id === id)!;
    assert.equal(raw[0], raw[1]);
    assert.equal(Math.abs(Number(raw[0]) - Number(expected)), 1);
  }
  assert.deepEqual([year[3].accepted, quantity[3].accepted], [1, 5]);
  assert.deepEqual([budget[0].rankedErrors, budget[2].rankedErrors], [8, 0]);
  assert.deepEqual(
    examples.filter((e) => e.status === "abstain").map((e) => e.id),
    ["chart-0682", "chart-0764"],
  );
});

test("new works preserve the shared stamp error and the distinct failure at matched coverage", () => {
  const { data, tables, extra } = replay(["holdout"]);
  assert.equal(
    sha(serialize(data)),
    "6666cbc0f5691158520ccf3c8a81426512fbcdedf62480c36f8db05ba54d578b",
  );
  const { scores, examples, budget } = tables.holdout!;
  assert.deepEqual(scores[0].failures, [
    "holdout-02",
    "holdout-05",
    "holdout-16",
    "holdout-21",
    "holdout-27",
  ]);
  assert.deepEqual(scores[1].failures, ["holdout-02"]);
  assert.deepEqual(budget[0].failures, ["holdout-05"]);
  assert.deepEqual([scores[1].accepted, scores[1].review, scores[1].abstain], [24, 7, 1]);
  const stamp = examples[1];
  assert.deepEqual([stamp.expected, stamp.answer, stamp.wrong], ["3472156", "3472456", true]);
  assert.equal(examples[4].reason, "disagree");
  const ranked = examples
    .filter((e) => e.raw[0] !== "unknown")
    .sort((a, b) => b.margins[0]! - a.margins[0]!)
    .slice(0, 24);
  assert.equal(ranked.filter((e) => e.status === "accept").length, 21);
  assert.deepEqual([extra.holdoutVisible![1].total, extra.holdoutVisible![1].review], [30, 6]);
  const erased = extra.holdoutErased![1];
  assert.deepEqual([erased.accepted, erased.review, erased.abstain], [0, 1, 1]);
  assert.ok(scores.slice(3).every((s) => !s.accepted && s.accuracy === null));
});

test("filing readings preserve exact printed decimals, paired rows and the first-prompt ceiling", () => {
  const { data, tables, extra } = replay(["filing"]);
  assert.equal(
    sha(serialize(data)),
    "cfc6151593c2d81aa240ec9324a88106c2027463200036c79db88b98673744bd",
  );
  const values = tables.millions!.examples;
  const years = tables.years!.examples;
  assert.equal(new Set(values.map((e) => e.expected)).size, 22);
  assert.equal(new Set(years.map((e) => e.expected)).size, 4);
  for (const e of [...values, ...years]) assert.deepEqual(e.raw, [e.expected, e.expected]);
  assert.deepEqual(
    values.filter((e) => e.expected.endsWith("0")).map((e) => e.expected),
    ["624.20", "140.60"],
  );
  assert.deepEqual(
    values.filter((e) => e.margins.some((gap) => gap! < 5)).map((e) => e.id),
    ["filing-18-value", "filing-19-value", "filing-21-value"],
  );
  const joint = extra.filingPairs!;
  assert.deepEqual(
    joint.map((r) => r.accepted),
    [22, 22, 22, 22, 22, 22, 19],
  );
  assert.ok(joint.every((r) => r.total === 22 && r.errors === 0 && r.abstain === 0));
  assert.deepEqual(
    joint.slice(0, 2).map((r) => r.seconds),
    [1989.686, 2708.126],
  );
});

test("Goa keeps the same 40 dates across views, including the inspection-date error", () => {
  const { data, tables, extra, requests, meanLog } = replay(["dates"]);
  assert.equal(
    sha(readFileSync("evidence/dates/predictions.jsonl")),
    "5c6c1074f5856da241880b0f1f8c9a076eae0ec00b697c8605804060148e6512",
  );
  assert.equal(
    sha(serialize(data)),
    "3e9ea1cb86a51e99cffc37039be8769a0d114e1da8022d8017a0f3bc83028916",
  );
  assert.deepEqual(requests, {
    pairs: 80,
    reused: 0,
    firstMs: 11441706,
    secondMs: 1715924,
    totalMs: 13157630,
  });
  const context = tables.dateContext!;
  const detail = tables.dateDetail!;
  const across = tables.dateAcross!;
  assert.deepEqual(context.scores[0].failures, ["goa-30-context"]);
  assert.deepEqual(detail.scores[0].failures, []);
  assert.deepEqual(across.scores[0].failures, ["goa-30"]);
  const rows = [context, detail, across];
  assert.deepEqual(
    rows.map((t) => t.scores.map((r) => r.accepted)),
    [
      [40, 37, 31, 23, 5, 0, 0],
      [36, 33, 29, 16, 3, 0, 0],
      [40, 35, 27, 15, 2, 1, 0],
    ],
  );
  assert.deepEqual(
    rows.map(({ scores }) => [scores[3].review, scores[3].abstain, scores[3].seconds]),
    [
      [17, 0, 6022.549],
      [20, 4, 7135.081],
      [25, 0, 11441.706],
    ],
  );
  for (const t of rows) assert.ok(t.budget.every((r) => !r.errors && !r.rankedErrors));
  for (const scores of Object.values(meanLog)) assert.ok(scores.every((r) => !r.rankedErrors));
  for (const [i, paired] of across.examples.entries()) {
    const a = context.examples[i];
    const b = detail.examples[i];
    assert.equal(a.id, `${paired.id}-context`);
    assert.equal(b.id, `${paired.id}-detail`);
    assert.equal(a.expected, b.expected);
    assert.equal(a.expected, paired.expected);
    assert.deepEqual(paired.raw, [a.raw[0], b.raw[0]]);
  }
  assert.deepEqual(
    rows.map((t) => {
      const { raw, reason, expected } = t.examples.find((e) => e.id.startsWith("goa-30"))!;
      assert.equal(expected, "2024-05-20");
      return [raw, reason];
    }),
    [
      [["25-07-2024", "2005/2024"], "incomplete"],
      [["20-05-2024", "20/05/2024"], "weak"],
      [["25-07-2024", "20-05-2024"], "disagree"],
    ],
  );
  assert.deepEqual(extra.dateChanges![0].gained, ["goa-30"]);
  assert.deepEqual(extra.dateChanges![3].gained, ["goa-20", "goa-33", "goa-39"]);
  assert.equal(extra.dateChanges![3].lost.length, 10);
});

test("complete replay counts 576 responses once, before the extra comparison across crops", () => {
  const { data, requests, tables } = replay();
  assert.equal(Object.keys(tables).length, 10);
  assert.deepEqual(requests, {
    pairs: 288,
    reused: 48,
    firstMs: 24495160,
    secondMs: 5064591,
    totalMs: 29559751,
  });
  assert.equal(
    sha(serialize(data)),
    "47cd274688dabc7854f9cf1bb5b1f3eab67ffa6cde890d9c7f6e1a5f950ef875",
  );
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

test("mean log probability closes two one-error gaps without changing the planned report", () => {
  const { data, meanLog, tables, requests } = replay([
    "stress",
    "holdout",
    "chart",
    "filing",
    "public",
  ]);
  assert.deepEqual(requests, {
    pairs: 208,
    reused: 48,
    firstMs: 13053454,
    secondMs: 3348667,
    totalMs: 16402121,
  });
  assert.equal(
    sha(serialize(data)),
    "01c3591673894c024acff00c2f9e6b7512bb92a7c56acca71e10109bceae91d5",
  );
  for (const id of ["rupees", "holdout", "chart", "millions", "years", "fact", "number"] as const) {
    const alternate = meanLog[id]!;
    const planned = tables[id]!.budget;
    for (const [i, r] of planned.entries())
      assert.deepEqual(
        [alternate[i].gate, alternate[i].accepted, alternate[i].errors, alternate[i].randomErrors],
        [r.gate, r.accepted, r.errors, r.randomErrors],
      );
  }
  assert.deepEqual(meanLog.rupees![0].failures, []);
  assert.deepEqual(meanLog.holdout![0].failures, ["holdout-05"]);
  assert.equal(meanLog.chart![0].rankedErrors, 7);
  assert.deepEqual(
    meanLog.fact!.map((s) => s.rankedErrors),
    [10, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    meanLog.number!.map((s) => s.rankedErrors),
    [3, 1, 0, 0, 0, 0],
  );
});

test("the first work alone explains 196 of the checks avoided in ascending ID order", () => {
  const groups = Map.groupBy(trials("evidence", "stress"), (t) => t.label.variant);
  assert.equal(groups.size, 4);
  let pairs = 0;
  let triples = 0;
  for (const group of groups.values()) {
    const qualifying = [];
    for (const { label, task, reads } of group) {
      assert.notEqual(assess(task, reads, 2).status, "accept");
      assert.match(label.date!, /-01-31$/);
      const years = 2026 - Number(label.date!.slice(0, 4));
      const adjustedPaise = Number(label.answer) * (100 + 7 * years);
      if (adjustedPaise >= 480000000) qualifying.push([label.group, adjustedPaise]);
    }
    assert.deepEqual(qualifying, [["work-01", 485700050]]);
    const others = group.length - 1;
    pairs += others;
    triples += (others * (others - 1)) / 2;
  }
  assert.deepEqual([pairs, triples, pairs + 2 * triples], [28, 84, 196]);
});
