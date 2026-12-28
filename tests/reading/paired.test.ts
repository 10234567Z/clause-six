import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { replay } from "../../scripts/analysis.ts";
import { dateViews, sweep, type Trial } from "../../scripts/scoring.ts";
import { inputsFor } from "../../scripts/traces.ts";
import { dateLabels } from "../../scripts/trials.ts";

// Import the server component's data checks without loading CSS in Node.
const css = registerHooks({
  load(url, context, next) {
    if (url.endsWith("/evaluation.module.css"))
      return { format: "module", shortCircuit: true, source: "export default {}" };
    return next(url, context);
  },
});
const { pairedRows, CropComparison, Groups } = await import("../../src/app/evaluation/Groups.tsx");
css.deregister();

function fixture() {
  const labels = dateLabels();
  const rows = inputsFor("evaluation", "dates").map((input, i): Trial => {
    const label = labels[i];
    const read = {
      text: i === 0 ? "unknown" : i === 3 || i === 4 ? "2001-02-03" : label.answer,
      truncated: false,
      tokens: 1,
      margin: 3,
      margins: [3],
      logprobs: [-0.1],
      seconds: 1,
      prefixCached: false,
    };
    return { ...input, label, reads: [read, { ...read, prefixCached: true }] };
  });
  const archive = "\n" + rows.map((row) => JSON.stringify(row)).join("\n\n") + "\n";
  const { context, detail, changes } = dateViews(rows);
  const before = sweep(context);
  const after = sweep(detail);
  return {
    before,
    after,
    changes,
    rows,
    archive,
    compare: () => pairedRows(before, after, changes, rows, archive),
  };
}

test("paired Goa results keep all seven gates, zero-coverage rows and physical line numbers", () => {
  const { compare, archive } = fixture();
  const results = compare();
  assert.deepEqual(
    results.map((r) => r.gate),
    ["direct", 0, 1, 2, 3, 4, 5],
  );
  for (const { gate, transitions, net } of results) {
    const active = gate === "direct" || gate <= 3;
    assert.equal(net, active ? 1 : 0);
    assert.deepEqual(
      transitions.map(({ id, from, to }) => [id, from, to]),
      active
        ? [
            ["goa-01", "abstain", "correct"],
            ["goa-02", "correct", "error"],
            ["goa-03", "error", "correct"],
          ]
        : [],
    );
    for (const { id, contextLine, detailLine } of transitions) {
      assert.equal(JSON.parse(archive.split("\n")[contextLine - 1]).id, `${id}-context`);
      assert.equal(JSON.parse(archive.split("\n")[detailLine - 1]).id, `${id}-detail`);
    }
  }
});

test("render paired raw links only when dates are included", () => {
  const report = replay(["stress", "public", "chart", "holdout", "filing"]);
  const partial = renderToStaticMarkup(createElement(Groups, { report }));
  assert.doesNotMatch(partial, /How much does the crop matter|evidence\/dates|#answer\/date/);
  const complete = renderToStaticMarkup(createElement(Groups, { report: replay() }));
  assert.match(complete, /How much does the crop matter/);
  assert.match(complete, /#answer\/dateAcross\/2\/goa-30/);
  assert.match(complete, /evidence\/dates\/predictions\.jsonl#L57/);
  const comparisons = fixture().compare();
  const html = renderToStaticMarkup(createElement(CropComparison, { comparisons }));
  assert.equal(html.match(/<table>/g)?.length, 7);
  assert.equal(html.match(/Model time<\/th><td>40\.0 s<\/td><td>40\.0 s<\/td>/g)?.length, 1);
  assert.equal(html.match(/Model time<\/th><td>1m 20s<\/td><td>1m 20s<\/td>/g)?.length, 6);
  assert.match(html, /goa-01 · Gain/);
  assert.match(html, /goa-02 · Loss/);
  const links = [...html.matchAll(/\/blob\/main\/evidence\/dates\/predictions\.jsonl#L(\d+)"/g)];
  assert.deepEqual(
    links.map((link) => Number(link[1])),
    Array(5).fill([2, 4, 6, 8, 10, 12]).flat(),
  );
});

test("reject inconsistent totals, duplicate, missing, overlapping or out-of-order pairs and gates", () => {
  const corruptions: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => f.after[2].errors++,
    (f) => f.before[0].total--,
    (f) => f.changes[0].gained.reverse(),
    (f) => f.changes[1].gained.fill("goa-01"),
    (f) => f.changes[2].lost.fill("goa-03"),
    (f) => {
      f.changes[3].lost.pop();
      f.changes[3].gained.pop();
    },
    (f) => f.rows.reverse(),
    (f) => f.rows.pop(),
    (f) => f.changes.pop(),
    (f) => f.before.reverse(),
  ];
  for (const corrupt of corruptions) {
    const f = fixture();
    corrupt(f);
    assert.throws(f.compare, assert.AssertionError);
  }
});
