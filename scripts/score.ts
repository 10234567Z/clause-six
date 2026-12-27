import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { minMargin, prompts } from "../src/reading/protocol.ts";
import { type RecordRow, type Item, sha, lines } from "./infer.ts";
import { type Trial, type Label, field, sweep, factPairs, decisionStudy } from "./scoring.ts";

const [root = "evidence", scope = "both"] = process.argv.slice(2);
if (!["public", "stress", "both"].includes(scope)) throw Error("Invalid scope");
const read = (f: string) => readFileSync(f, "utf8");
const sample = JSON.parse(read("evaluation/public/sample.json"));
const data: Record<string, unknown> = {};
function load(name: "public" | "stress") {
  const rows = lines<RecordRow>(read(join(root, name, "predictions.jsonl")));
  const labels: Label[] =
    name === "public" ? sample.labels : lines<Label>(read("evaluation/stress/labels.jsonl"));
  const stress = name === "stress" ? lines<Item>(read("evaluation/stress/inputs.jsonl")) : null;
  const source = root === "evidence" ? null : lines<Item>(read(join(root, name, "inputs.jsonl")));
  if (rows.length !== labels.length) throw Error(`Trace incomplete for ${name}`);
  return rows.map((r, i): Trial => {
    const label = labels[i],
      input = source?.[i] ?? stress?.[i];
    const task = name === "stress" ? "rupees" : label.id.startsWith("fact-") ? "fact" : "number";
    if (
      r.id !== label.id ||
      r.task !== task ||
      r.sha256 !== (stress?.[i].sha256 ?? label.group) ||
      (input &&
        (input.id !== r.id ||
          sha(JSON.stringify(prompts(input.task, input.question))) !== r.promptHash))
    )
      throw Error("Mismatched trace: " + label.id);
    if (r.reads.length !== 2) throw Error("Missing view");
    for (const v of r.reads) {
      if (
        v.tokens !== v.margins.length ||
        v.tokens !== v.logprobs.length ||
        !Number.isFinite(v.seconds) ||
        v.seconds < 0 ||
        v.margin !== (v.tokens ? Math.min(...v.margins) : null) ||
        typeof v.text !== "string" ||
        typeof v.truncated !== "boolean" ||
        !v.margins.every((m) => Number.isFinite(m) && m >= 0)
      )
        throw Error("Bad trace: " + r.id);
    }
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
if (scope !== "stress") {
  const items = load("public");
  const facts = items.filter((i) => i.task === "fact");
  show("fact", facts);
  show(
    "number",
    items.filter((i) => i.task === "number"),
  );
  data.pairs = factPairs(facts);
}
if (scope !== "public") {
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
  if (report !== read("evidence/scores.json")) throw Error("Replay differs from the published scores");
  console.log("All scores agree with the public report.");
} else {
  const file = join(root, scope === "both" ? "scores.json" : scope + "-scores.json");
  writeFileSync(file, report);
  console.log("Full report including failures:", file);
}
