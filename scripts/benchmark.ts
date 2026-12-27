import { join, resolve } from "node:path";
import { infer, verifyInputs } from "./infer.ts";
import { frozen, subsets } from "./traces.ts";

// No labels are loaded here. The separate scorer validates the traces against the frozen sample.
const [dir, subset = "all"] = process.argv.slice(2);
if (!dir || ![...subsets, "all"].includes(subset))
  throw Error(`Usage: node scripts/benchmark.ts DATA_DIRECTORY [${subsets.join("|")}|all]`);
for (const name of subsets) {
  if (subset !== "all" && subset !== name) continue;
  const root = resolve(dir, name);
  const inputs = verifyInputs(root, frozen[name]);
  await infer(root, inputs, join(root, "predictions.jsonl"));
}
