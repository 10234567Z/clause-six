import { accessSync, constants, lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { infer, privateDirectory, verifyInputs } from "./infer.ts";
import { frozen, subsets } from "./traces.ts";

// No labels are loaded here. The separate scorer validates the traces against the frozen sample.
const [dir, subset = "all", ...surplus] = process.argv.slice(2);
if (!dir || surplus.length || ![...subsets, "all"].includes(subset))
  throw Error(`Usage: node scripts/benchmark.ts DATA_DIRECTORY [${subsets.join("|")}|all]`);

// A set can take hours. Catch collisions, missing sets and damaged inputs
// across the entire requested run before starting the first reader process.
const selected = subsets.filter((name) => subset === "all" || subset === name);
const paths = selected.map((name) => {
  const root = privateDirectory(resolve(dir, name));
  accessSync(root, constants.W_OK | constants.X_OK);
  const output = join(root, "predictions.jsonl");
  if (lstatSync(output, { throwIfNoEntry: false }))
    throw Error(`Existing output: ${output}. Preserve it and run only unfinished sets.`);
  return { name, root, output };
});
const batches = paths.map(({ root, name, output }) => ({
  root,
  output,
  inputs: verifyInputs(root, frozen[name]),
}));
for (const { root, output, inputs } of batches) {
  await infer(root, inputs, output);
}
