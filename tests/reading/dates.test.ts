import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dateLabels } from "../../scripts/trials.ts";
import { inputsFor } from "../../scripts/traces.ts";
import { sha } from "../../scripts/infer.ts";
import { dateViews, equalBudget, sweep, type Trial } from "../../scripts/scoring.ts";
import { questions } from "../../src/desk/draft.ts";
import { prompts } from "../../src/reading/protocol.ts";

const labels = dateLabels();
const selections = inputsFor("evaluation", "dates");
test("the two crops per record ask exactly the desk question on 80 different inputs", () => {
  const { question, task } = questions.completion;
  assert.equal(
    sha(readFileSync("evaluation/dates/labels.csv")),
    "65a8828adfeb0a174628830ae19ece97cc87db00558e2e76bfcbb9c297135067",
  );
  assert.equal(
    sha(readFileSync("evaluation/dates/regions.csv")),
    "45665eec186089d56fb9b31e423eb004985c0dbb9c82f38ece5fb3e586fdec6e",
  );
  assert.equal(selections.length, 80);
  assert.deepEqual(
    selections.map((s) => s.id),
    labels.map((l) => l.id),
  );
  assert.equal(new Set(selections.map((s) => s.sha256)).size, 80);
  assert.equal(new Set(labels.map((l) => l.group)).size, 40);
  assert.ok(selections.every((s) => s.promptHash === sha(JSON.stringify(prompts(task, question)))));
});

test("across selections uses each first answer and its time; the context budget stays fixed", () => {
  // Local scorer fixtures only. Force a gain, a loss, and a shared mistake.
  const items: Trial[] = selections.slice(0, 6).map((s, i) => {
    const label = labels[i];
    const first = {
      text: i === 1 || i === 2 ? label.answer : "2001-02-03",
      tokens: 1,
      seconds: 50,
      margin: 3,
      margins: [3],
      logprobs: [-0.1],
      truncated: false,
      prefixCached: false,
    };
    return {
      ...s,
      label,
      reads: [first, { ...first, text: label.answer, seconds: 7, prefixCached: true }],
    };
  });
  const { context, detail, across, changes } = dateViews(items);
  assert.equal(sweep(context)[1].seconds, 171);
  assert.equal(sweep(detail)[1].seconds, 171);
  assert.equal(sweep(across)[1].seconds, 300);
  assert.equal(sweep(across)[1].review, 2);
  assert.deepEqual(sweep(across)[1].failures, ["goa-03"]);
  assert.deepEqual(changes[1], { gate: 0, gained: ["goa-01"], lost: ["goa-02"] });
  assert.equal(equalBudget(across)[0].rankedErrors, 1);
  assert.deepEqual(equalBudget(across)[0].failures, ["goa-01"]);
  assert.throws(() => dateViews(items.slice(1)));
  assert.throws(() => dateViews([items[1], items[0]]));
  assert.throws(() => dateViews([items[0], { ...items[1], sha256: items[0].sha256 }]));
});
