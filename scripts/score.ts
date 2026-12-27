import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { minMargin } from "../src/reading/protocol.ts";
import { type RecordRow, lines } from "./infer.ts";
import { inputsFor, trace } from "./traces.ts";
import { type Trial, type Label, field, sweep, factPairs, decisionStudy } from "./scoring.ts";

const [root = "evidence", scope = "all"] = process.argv.slice(2);
if (!["public", "stress", "chart", "all"].includes(scope)) throw Error("Invalid scope");
const read = (f: string) => readFileSync(f, "utf8");
const sample = JSON.parse(read("evaluation/public/sample.json"));
const hashes = {
  ...JSON.parse(read("evaluation/public/prompts.json")),
  ...JSON.parse(read("evaluation/chart/prompts.json")),
};
const data: Record<string, unknown> = {};
function load(name: "public" | "stress" | "chart") {
  const rows = lines<RecordRow>(read(join(root, name, "predictions.jsonl")));
  const labels: Label[] =
    name === "public" ? sample.labels : lines<Label>(read(`evaluation/${name}/labels.jsonl`));
  const stress = name === "stress" ? inputsFor("evaluation", "stress") : null;
  const source = root === "evidence" ? null : inputsFor(root, name);
  if (rows.length !== labels.length || (source && source.length !== labels.length))
    throw Error(`Trace incomplete for ${name}`);
  return rows.map((r, i): Trial => {
    const label = labels[i];
    const task =
      name === "stress"
        ? "rupees"
        : name === "chart"
          ? "chart"
          : label.id.startsWith("fact-")
            ? "fact"
            : "number";
    trace(
      r,
      stress?.[i] ?? { id: label.id, task, sha256: label.group, promptHash: hashes[label.id] },
      rows[i - 1]?.sha256,
    );
    if (r.id !== label.id || r.task !== task) throw Error("Label mismatch: " + r.id);
    if (source) trace(r, source[i], rows[i - 1]?.sha256);
    return { ...r, label };
  });
}
function show(name: string, rows: Trial[]) {
  const scores = sweep(rows);
  data[name] = scores;
  console.log(name);
  console.table(scores.map(({ failures: _, ...summary }) => summary));
  data[name + "ById"] = rows.map((t) => {
    const result = field(t, minMargin);
    return {
      id: t.id,
      source: t.label.sourceId ?? t.label.transformation,
      expected: t.label.answer,
      raw: t.reads.map((r) => r.text),
      margins: t.reads.map((r) => r.margin),
      ...result,
    };
  });
}
if (scope === "all" || scope === "public") {
  const items = load("public");
  const facts = items.filter((i) => i.task === "fact");
  show("fact", facts);
  show(
    "number",
    items.filter((i) => i.task === "number"),
  );
  data.pairs = factPairs(facts);
}
if (scope === "all" || scope === "chart") {
  const items = load("chart");
  show("chart", items);
  data.chartGroups = Object.fromEntries(
    ["year", "quantity"].map((k) => [k, sweep(items.filter((i) => i.label.variant === k))]),
  );
}
if (scope === "all" || scope === "stress") {
  const items = load("stress");
  show("rupees", items);
  data.conditions = Object.fromEntries(
    [...Map.groupBy(items, (i) => i.label.variant)].map(([k, rows]) => [k, sweep(rows)]),
  );
  const decisions = decisionStudy(items);
  data.decisions = decisions;
  console.log("Experience · 368 correlated calculations, eight underlying works");
  console.table(decisions.map(({ failures: _, ...m }) => m));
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
