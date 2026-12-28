import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { replay } from "../../scripts/analysis.ts";
import { differences } from "../../scripts/compare-run.ts";
import { equalBudget } from "../../scripts/scoring.ts";
import { publishedRows, trace } from "../../scripts/traces.ts";

const check = (...args: string[]) =>
  spawnSync(process.execPath, ["scripts/compare-run.ts", ...args], { encoding: "utf8" });

function setup(t: TestContext, name: "filing" | "holdout" | "dates") {
  const root = mkdtempSync(join(tmpdir(), "clause-six-compare-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, name);
  mkdirSync(dir);
  copyFileSync(`evaluation/${name}/inputs.jsonl`, join(dir, "inputs.jsonl"));
  const file = join(dir, "predictions.jsonl");
  const rows = publishedRows(name);
  function run() {
    const bytes = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    writeFileSync(file, bytes);
    const result = check(root, name);
    assert.equal(readFileSync(file, "utf8"), bytes);
    assert.deepEqual(readdirSync(root), [name]);
    assert.deepEqual(readdirSync(dir).sort(), ["inputs.jsonl", "predictions.jsonl"]);
    return result;
  }
  return { root, file, rows, run };
}

test("timing and token score drift are reported independently of raw answers", (t) => {
  const { rows, run } = setup(t, "filing");
  const answer = rows[0].reads[1];
  answer.seconds += 4;
  answer.margins[1] += 0.25;
  answer.logprobs[1] -= 0.001;
  const same = run();
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /88 responses.*archive 2708\.126, run 2712\.126/);
  assert.match(same.stdout, /gap 0\.25, log probability 0\.001/);
  answer.text += " "; // Preserves the normalized answer.
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /Response changed: filing-01-value prompt 2: text/);
  assert.doesNotMatch(changed.stderr, /Decision changed|Scores or failure/);
  assert.doesNotMatch(changed.stdout, /agree with the archive/);
});

test("a change at just one cutoff fails even if totals for all rules stay equal", (t) => {
  const { rows, run } = setup(t, "filing");
  const [high, low] = ["01", "18"].map(
    (key) => rows.find((r) => r.id === `filing-${key}-value`)!.reads[1],
  );
  for (const [answer, gap] of [
    [high, 4.5],
    [low, 5.5],
  ] as const) {
    answer.margins.fill(gap);
    answer.margin = gap;
    answer.logprobs.fill(-0.1);
  }
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /Decision changed: filing-01-value \(rules: 5\)/);
  assert.match(changed.stderr, /Decision changed: filing-18-value \(rules: 5\)/);
  assert.doesNotMatch(changed.stderr, /Response changed|Scores or failure/);
});

test("dateAcross decisions can swap while both crops' decisions and all totals stay equal", (t) => {
  const { rows, run } = setup(t, "dates");
  // Both detail prompt pairs already fail rule 1. Only the across-crop pairs
  // use these first answers with a matching, confident context answer.
  const [six, eleven] = ["06", "11"].map(
    (key) => rows.find((r) => r.id === `goa-${key}-detail`)!.reads[0],
  );
  six.margin = six.margins[0] = 1.01;
  eleven.margin = eleven.margins[0] = 0.99;
  const changed = run();
  assert.equal(changed.status, 1);
  assert.deepEqual(changed.stderr.trim().split("\n"), [
    "Decision changed: goa-06 (rules: 1)",
    "Decision changed: goa-11 (rules: 1)",
  ]);
});

test("changed matched-budget errors fail even when every prompt decision is unchanged", (t) => {
  const { rows, run } = setup(t, "holdout");
  const answer = rows.find((r) => r.id === "holdout-05")!.reads[0];
  answer.logprobs.fill(-2);
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /Scores or failure lists changed: holdoutMeanLog/);
  assert.doesNotMatch(changed.stderr, /Decision changed|Response changed/);
});

test("the same number of minimum-gap errors can conceal a different failed work", (t) => {
  const { rows, run } = setup(t, "holdout");
  const answer = rows.find((r) => r.id === "holdout-05")!.reads[0];
  answer.margin = answer.margins[1] = 0.3;
  answer.logprobs[1] = -0.56;
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /minimumGap rule 0: out \[holdout-05\], in \[holdout-02\]/);
  assert.match(changed.stderr, /Scores or failure lists changed: holdoutBudget$/m);
  assert.doesNotMatch(changed.stderr, /Decision changed|Response changed|meanLogprob/);
});

test("a ranked failure list must preserve the order of errors even at fixed membership", () => {
  // The ChartQA input manifest contains benchmark questions and stays outside Git.
  const baseline = replay(["chart"]);
  const run = replay(["chart"]);
  const fields = run.fields.get("chart")!;
  const i = fields.findIndex((r) => r.id === "chart-1661");
  const row = publishedRows("chart")[i];
  row.reads[0].logprobs[0] = -0.6749714806168978;
  trace(row, publishedRows("chart")[i]);
  fields[i].reads = row.reads;
  run.meanLog.chart = equalBudget(fields, "meanLogprob");
  const { answers, verdicts, selections, changed } = differences(baseline, run);
  assert.deepEqual(changed, ["chartMeanLog"]);
  assert.deepEqual([answers, verdicts, selections], [[], [], []]);
});

test("reject unsafe totals, including a sum of valid integer millisecond counts", (t) => {
  const { rows, run } = setup(t, "filing");
  rows[0].reads[0].seconds = 5e12;
  rows[0].reads[1].seconds = 5e12;
  const bad = run();
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Unsafe total model time/);
});

test("a different set of correctly ranked fields changes the manual queue", (t) => {
  const { rows, run } = setup(t, "filing");
  const answer = rows.find((r) => r.id === "filing-21-value")!.reads[0];
  answer.margin = answer.margins[0] = 6.98;
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /minimumGap rule 5: out \[filing-07-value\], in \[filing-21-value\]/);
  assert.doesNotMatch(changed.stderr, /Decision changed|Response changed|Scores or failure/);
});

test("comparison requires a complete, separate scored run with valid inputs and scope", (t) => {
  const { root, file, rows, run } = setup(t, "filing");
  for (const args of [[], [root, "records"], [root, "filing", "holdout"]])
    assert.equal(check(...args).status, 2);
  assert.match(check(root, "filing").stderr, /Supply separate filing predictions/);
  symlinkSync(resolve("evidence/filing/predictions.jsonl"), file);
  assert.match(check(root, "filing").stderr, /Supply separate filing predictions/);
  rmSync(file);
  rows[0].reads[0].margin = -1;
  assert.match(run().stderr, /Bad trace: filing-01-value/);
  rows.pop();
  assert.match(run().stderr, /Trace incomplete for filing/);
  writeFileSync(join(root, "filing", "inputs.jsonl"), "");
  assert.match(run().stderr, /Manifest differs from the frozen filing input/);
});
