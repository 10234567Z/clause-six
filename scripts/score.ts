import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fieldGap } from "../src/reading/protocol.ts";
import { subsets } from "./traces.ts";
import { trials } from "./trials.ts";
import {
  type FieldTrial,
  field,
  sweep,
  equalBudget,
  factPairs,
  filingPairs,
  dateViews,
  decisionStudy,
} from "./scoring.ts";

const [root = "evidence", scope = "all"] = process.argv.slice(2);
if (![...subsets, "all"].includes(scope)) throw Error("Invalid scope");
const read = (f: string) => readFileSync(f, "utf8");
const data: Record<string, unknown> = {};
function show(name: string, rows: FieldTrial[]) {
  const scores = sweep(rows);
  data[name] = scores;
  data[name + "Budget"] = equalBudget(rows);
  console.log(name);
  console.table(scores.map(({ failures: _, ...summary }) => summary));
  data[name + "ById"] = rows.map((t) => {
    const gate = fieldGap(t.task);
    const result = field(t, gate);
    return {
      id: t.id,
      gate,
      source: t.label.sourceId ?? t.label.transformation,
      expected: t.label.answer,
      raw: t.reads.map((r) => r.text),
      margins: t.reads.map((r) => r.margin),
      ...result,
    };
  });
}
if (scope === "all" || scope === "public") {
  const items = trials(root, "public");
  const facts = items.filter((i) => i.task === "fact");
  show("fact", facts);
  show(
    "number",
    items.filter((i) => i.task === "number"),
  );
  data.pairs = factPairs(facts);
}
if (scope === "all" || scope === "chart") {
  const items = trials(root, "chart");
  show("chart", items);
  data.chartGroups = Object.fromEntries(
    ["year", "quantity"].map((k) => [k, sweep(items.filter((i) => i.label.variant === k))]),
  );
}
for (const name of ["stress", "holdout"] as const) {
  if (scope !== "all" && scope !== name) continue;
  const items = trials(root, name);
  show(name === "stress" ? "rupees" : "holdout", items);
  data[name === "stress" ? "conditions" : "holdoutConditions"] = Object.fromEntries(
    [...Map.groupBy(items, (i) => i.label.variant)].map(([k, rows]) => [k, sweep(rows)]),
  );
  if (name === "holdout") {
    data.holdoutVisible = sweep(items.filter((i) => !i.label.occluded));
    data.holdoutErased = sweep(items.filter((i) => i.label.occluded));
    continue;
  }
  const decisions = decisionStudy(items);
  data.decisions = decisions;
  console.log("Experience · 368 correlated calculations, eight underlying works");
  console.table(decisions.map(({ failures: _, ...m }) => m));
}
if (scope === "all" || scope === "filing") {
  const items = trials(root, "filing");
  show(
    "millions",
    items.filter((t) => t.task === "decimal"),
  );
  show(
    "years",
    items.filter((t) => t.task === "year"),
  );
  const paired = filingPairs(items);
  data.filingPairs = paired;
  console.log("Filing · both fields on the same row");
  console.table(paired.map(({ failures: _, ...m }) => m));
}
if (scope === "all" || scope === "dates") {
  const { context, detail, across, changes } = dateViews(trials(root, "dates"));
  show("dateContext", context);
  show("dateDetail", detail);
  show("dateAcross", across);
  data.dateChanges = changes;
}
const report = JSON.stringify(data, null, 2) + "\n";
if (root === "evidence") {
  const published = read("evidence/scores.json");
  const all = JSON.parse(published);
  const expected =
    scope === "all"
      ? published
      : JSON.stringify(Object.fromEntries(Object.keys(data).map((k) => [k, all[k]])), null, 2) + "\n";
  if (report !== expected) throw Error("Replay differs from the published scores");
  console.log(`Replayed scores (${scope}) agree with the public report.`);
} else {
  const file = join(root, scope === "all" ? "scores.json" : scope + "-scores.json");
  writeFileSync(file, report);
  console.log("Full report including failures:", file);
}
