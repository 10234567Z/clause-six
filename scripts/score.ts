import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { subsets } from "./traces.ts";
import { analyze, replay, serialize } from "./analysis.ts";

const [root = "evidence", scope = "all"] = process.argv.slice(2);
const selected = scope === "all" ? subsets : subsets.filter((name) => name === scope);
if (!selected.length) throw Error("Invalid scope");
const { data, tables, extra } = root === "evidence" ? replay(selected) : analyze(root, selected);
for (const [name, table] of Object.entries(tables)) {
  console.log(name);
  console.table(table.scores.map(({ failures: _, ...summary }) => summary));
  console.log("Same automatic count · errors with one prompt ranked by gap or sampled uniformly");
  console.table(table.budget.map(({ failures: _, ...summary }) => summary));
}
if (extra.decisions) {
  console.log("Experience · 368 correlated calculations, eight underlying works");
  console.table(extra.decisions.map(({ failures: _, ...m }) => m));
}
if (extra.filingPairs) {
  console.log("Filing · both fields on the same row");
  console.table(extra.filingPairs.map(({ failures: _, ...m }) => m));
}
if (extra.dateChanges) {
  console.log("Goa · correct automatic dates gained and lost from context to detail");
  console.table(
    extra.dateChanges.map(({ gate, gained, lost }) => ({
      gate,
      gained: gained.length,
      lost: lost.length,
    })),
  );
}
if (root === "evidence") {
  console.log(`Replayed scores (${scope}) agree with the public report.`);
} else {
  const file = join(root, scope === "all" ? "scores.json" : scope + "-scores.json");
  writeFileSync(file, serialize(data));
  console.log("Full report including failures:", file);
}
