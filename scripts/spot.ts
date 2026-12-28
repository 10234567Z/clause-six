import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { assess } from "../src/reading/protocol.ts";
import { infer, lines, verifyInputs, type RecordRow } from "./infer.ts";
import { checkIdentity, frozen, publishedRows, subsets, trace } from "./traces.ts";

const [dir, scope, id, ...surplus] = process.argv.slice(2);
if (
  !dir ||
  surplus.length ||
  ![...subsets, "records", "all"].includes(scope) ||
  (id && scope === "all")
)
  throw Error("Pass a private input directory, a scope and optionally one field ID.");
const selected = scope === "all" ? subsets : [scope as keyof typeof frozen];
for (const name of selected) {
  // Check availability before setup or a multi-gigabyte download. No
  // reference text or score is passed to the reader.
  const archived = id ? publishedRows(name) : [];
  if (id && archived.filter((r) => r.id === id).length !== 1)
    throw Error(`Choose an archived ID from evidence/${name}/predictions.jsonl`);
  if (dir === "--reference") {
    if (!id) throw Error("Supply a field ID for the reference check");
    console.log(`${name}: verified archived response file and ID ${id}`);
    continue;
  }
  const root = resolve(dir, name);
  const items = verifyInputs(root, frozen[name]);
  console.log(`${name}: verified ${items.length} questions, images and prompt pairs`);
  if (!id) continue;
  const item = items.find((f) => f.id === id);
  if (!item) throw Error(`Choose a frozen ${name} ID from ${join(root, "inputs.jsonl")}`);
  const index = items.indexOf(item);
  checkIdentity(archived[index], item);
  const dest = join(root, `spot-${item.id}.jsonl`);
  await infer(root, [item], dest);
  // Only after the worker closes, compare its answers with the published run.
  // A single field starts cold even if the main run reused its image context.
  const [row] = lines<RecordRow>(readFileSync(dest, "utf8"));
  trace(row, item);
  const recorded = publishedRows(name);
  const previous = recorded[index];
  trace(previous, item, recorded[index - 1]?.sha256);
  function describe(r: RecordRow) {
    const { answer, status, reason } = assess(r.task, r.reads);
    const [a, b] = r.reads;
    return { first: a.text, second: b.text, status, reason, answer };
  }
  const fresh = describe(row),
    published = describe(previous);
  console.table({ fresh, published });
  if (
    row.reads.every(
      (r, i) => r.text === previous.reads[i].text && r.tokens === previous.reads[i].tokens,
    )
  ) {
    const diffs = row.reads.flatMap((r, i) =>
      r.margins.map((gap, j) => Math.abs(gap - previous.reads[i].margins[j])),
    );
    if (diffs.length)
      console.log(`Largest token gap change across ${diffs.length} tokens: ${Math.max(...diffs)}`);
  }
  console.log("Fresh trace:", dest);
  if (JSON.stringify(fresh) !== JSON.stringify(published)) {
    console.error(
      "Text or decision differs. Check inference settings and numerical variation. No retry made.",
    );
    process.exitCode = 1;
  }
}
