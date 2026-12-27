import { join, resolve } from "node:path";
import { infer, verifyInputs } from "./infer.ts";

// No labels are loaded here. The separate scorer validates the traces against the frozen sample.
const frozen = {
  public: "c18859e47046370c4a1edf26beaf2b9930809f8e87b9ed829c8f2f9e34b9cb99",
  stress: "4f4ab804dbc1452c9d6021d0411f5d9f8b46bede5a92060c0f08c0da4813aab8",
};
const [dir, subset = "both"] = process.argv.slice(2);
if (!dir || !["public", "stress", "both"].includes(subset))
  throw Error("Usage: node scripts/benchmark.ts DATA_DIRECTORY [public|stress|both]");
for (const name of ["stress", "public"] as const) {
  if (subset !== "both" && subset !== name) continue;
  const root = resolve(dir, name);
  const inputs = verifyInputs(root, frozen[name]);
  await infer(root, inputs, join(root, "predictions.jsonl"));
}
