import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { assess } from "../src/reading/protocol.ts";
import { infer, lines, verifyInputs, type RecordRow } from "./infer.ts";
import { bind, frozen, subsets, trace } from "./traces.ts";

const [dir, scope, id] = process.argv.slice(2);
if (!dir || ![...subsets, "records", "all"].includes(scope) || (id && scope === "all"))
  throw Error("Pass a private input directory, a scope and optionally one field ID.");
const selected = scope === "all" ? subsets : [scope as keyof typeof frozen];
for (const name of selected) {
  const root = resolve(dir, name);
  const items = verifyInputs(root, frozen[name]);
  console.log(`${name}: verified ${items.length} questions and their images`);
  if (!id) continue;
  const item = items.find((f) => f.id === id);
  if (!item) throw Error(`Choose a frozen ${name} ID from ${join(root, "inputs.jsonl")}`);
  const dest = join(root, `spot-${item.id}.jsonl`);
  await infer(root, [item], dest);
  // Only after the worker closes, compare its answers with the published run.
  // A single field starts cold even if the main run reused its image context.
  const [row] = lines<RecordRow>(readFileSync(dest, "utf8"));
  trace(row, bind(item));
  const recorded = lines<RecordRow>(readFileSync(`evidence/${name}/predictions.jsonl`, "utf8"));
  const index = items.indexOf(item);
  const previous = recorded[index];
  trace(previous, bind(item), recorded[index - 1]?.sha256);
  function describe(r: RecordRow) {
    const { answer, status, reason } = assess(r.task, r.reads);
    const [a, b] = r.reads;
    return { first: a.text, second: b.text, status, reason, answer };
  }
  const fresh = describe(row),
    published = describe(previous);
  console.table({ fresh, published });
  console.log("Fresh trace:", dest);
  if (JSON.stringify(fresh) !== JSON.stringify(published)) {
    console.error(
      "Text or decision differs. Check inference settings and numerical variation. No retry made.",
    );
    process.exitCode = 1;
  }
}
