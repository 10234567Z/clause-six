import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateDirectory } from "./infer.ts";
import { subsets } from "./traces.ts";
import { analyze, replay, serialize, type TableId } from "./analysis.ts";

const [root = "evidence", scope = "all", ...extraArgs] = process.argv.slice(2);
if (extraArgs.length) throw Error(`Usage: node scripts/score.ts [root] [all|${subsets.join("|")}]`);
const selected = scope === "all" ? subsets : subsets.filter((name) => name === scope);
if (!selected.length) throw Error("Invalid scope");
const output = root === "evidence" ? null : privateDirectory(root);
const { data, tables, extra, meanLog, requests } =
  root === "evidence" ? replay(selected) : analyze(root, selected);
for (const [name, table] of Object.entries(tables)) {
  console.log(name);
  console.table(table.scores.map(({ failures: _, ...summary }) => summary));
  console.log("Same count · first prompt ranked by minimum gap or sampled uniformly");
  console.log("meanLogErrors: retrospective check ranking by mean token log probability");
  const alternate = meanLog[name as TableId]!;
  console.table(
    table.budget.map(({ failures: _, ...summary }, i) => ({
      ...summary,
      meanLogErrors: alternate[i].rankedErrors,
    })),
  );
}
if (extra.decisions) {
  console.log("Experience · 368 correlated calculations, eight underlying works");
  console.table(extra.decisions.map(({ failures: _, ...m }) => m));
}
if (extra.claims) {
  const { opposite, trueFirst, positionCorrect, truth } = extra.claims;
  console.log(
    `VTabFact · retrospective check: ${trueFirst}/${opposite} opposite pairs start true. ` +
      `Guessing true then false gets ${positionCorrect}/${tables.fact!.scores[0].total} right.`,
  );
  console.table(
    Object.entries(truth).flatMap(([label, rows]) =>
      rows.map(({ gate, total, accepted, errors, review, abstain }) => ({
        label,
        gate,
        total,
        accepted,
        errors,
        review,
        abstain,
      })),
    ),
  );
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
const seconds = (ms: number) => (ms / 1000).toFixed(3);
console.log(
  `Model requests: ${requests.pairs * 2} on ${requests.pairs} image–question pairs. ` +
    `First prompts: ${seconds(requests.firstMs)} s (${requests.reused} reused image prefixes); ` +
    `second prompts: ${seconds(requests.secondMs)} s. Total: ${seconds(requests.totalMs)} s.`,
);
if (!output) {
  console.log(`Replayed scores (${scope}) agree with the public report.`);
} else {
  const file = join(output, scope === "all" ? "scores.json" : scope + "-scores.json");
  // Replace a previous report atomically, without following a link at its name.
  const temporary = mkdtempSync(join(output, ".scores-"));
  try {
    const staged = join(temporary, "report");
    writeFileSync(staged, serialize(data), { mode: 0o600, flag: "wx" });
    renameSync(staged, file);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  console.log("Full report including failures:", file);
}
