import { join, resolve } from "node:path";
import { infer, verifyInputs } from "./infer.ts";
import { frozen } from "./traces.ts";

// No labels are loaded here. The separate scorer validates the traces against the frozen sample.
const [dir, subset = "both"] = process.argv.slice(2);
if (!dir || !["public", "stress", "both"].includes(subset))
  throw Error("Usage: node scripts/benchmark.ts DATA_DIRECTORY [public|stress|both]");
for (const name of ["stress", "public"] as const) {
  if (subset !== "both" && subset !== name) continue;
  const root = resolve(dir, name);
  const inputs = verifyInputs(root, frozen[name]);
  await infer(root, inputs, join(root, "predictions.jsonl"));
}
