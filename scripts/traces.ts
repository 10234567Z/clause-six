import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prompts, type Task } from "../src/reading/protocol.ts";
import { type RecordRow, type Item, lines, sha } from "./infer.ts";

export const frozen = {
  chart: "317291c038f7647c9a44c73926a6db8a8196fadccbeea0c4a8b484c0c24fdc2e",
  public: "c18859e47046370c4a1edf26beaf2b9930809f8e87b9ed829c8f2f9e34b9cb99",
  stress: "4f4ab804dbc1452c9d6021d0411f5d9f8b46bede5a92060c0f08c0da4813aab8",
  records: "d6a1ce1f4b1c2874e62b524310097863745791bd83da232d5c91c755b03eaeec",
  filing: "69cb2b9b466c9b07cd92702e9da8a44cc9fe0ca4d013846a2dae93ec33c13e3a",
  holdout: "3dba1a5478a1327a871a96640c55eec31808206e1286393405a7abb2eeddb664",
  dates: "e65ea72397f334c4c4f80e0d1e957da5a4b7b2bd29dc515e8f590683989c9c1d",
};
export const subsets = ["stress", "public", "chart", "holdout", "filing", "dates"] as const;
export type Subset = (typeof subsets)[number];

/** A score replay alone cannot detect changes to a non-minimum token gap,
 * log probability or individual request time. Check the entire archived file. */
export function publishedRows(name: keyof typeof frozen, bytes?: Buffer) {
  const file = `${name}/predictions.jsonl`;
  const rows = bytes ?? readFileSync(join("evidence", file));
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").trimEnd().split("\n");
  const entries = manifest.filter((entry) => entry.endsWith(`  ${file}`));
  if (entries.length !== 1 || entries[0] !== `${sha(rows)}  ${file}`)
    throw Error(`Published trace fingerprint mismatch: ${name}`);
  return lines<RecordRow>(rows.toString("utf8"));
}

/** GitHub counts empty lines too. Keep their offsets when linking a result
 * from a filtered set (one notice, one question type, or a pair of crops). */
export function traceLocations(text: string) {
  return text.split("\n").flatMap((line, i) => (line.trim() ? [i + 1] : []));
}

export function publishedLocations(name: keyof typeof frozen) {
  const bytes = readFileSync(join("evidence", name, "predictions.jsonl"));
  const rows = publishedRows(name, bytes);
  const locations = traceLocations(bytes.toString("utf8"));
  if (rows.length !== locations.length) throw Error(`Missing trace location: ${name}`);
  return rows.map((row, i) => ({ ...row, line: locations[i] }));
}

export function bind(item: Item) {
  const { id, task, sha256, question } = item;
  return { id, task, sha256, promptHash: sha(JSON.stringify(prompts(task, question))) };
}
export function inputsFor(root: string, name: keyof typeof frozen) {
  const raw = readFileSync(join(root, name, "inputs.jsonl"), "utf8");
  if (sha(raw) !== frozen[name]) throw Error(`Manifest differs from the frozen ${name} input`);
  return lines<Item>(raw).map(bind);
}

// The pinned language head has 100,278 rows. With the top logit shifted to
// zero, one other term of the softmax denominator equals exp(-gap) and
// none of the others exceed it. Allow for the native FP32 subtraction.
function possibleLogprob(p: number, gap: number) {
  const runnerUp = Math.exp(-gap);
  const tolerance = 1e-6;
  return (
    Number.isFinite(p) &&
    p <= 0 &&
    p <= -Math.log1p(runnerUp) + tolerance &&
    p >= -Math.log1p(100277 * runnerUp) - tolerance
  );
}

export function trace(row: RecordRow, expected: ReturnType<typeof bind>, previousImage?: string) {
  const { id, task, sha256, promptHash } = expected;
  if (row.id !== id || row.task !== task || row.sha256 !== sha256 || row.promptHash !== promptHash)
    throw Error(`Mismatched trace: ${id}`);
  if (!Array.isArray(row.reads) || row.reads.length !== 2) throw Error(`Missing view: ${id}`);
  // The task fixes both token budgets, regardless of the text of the question.
  const budgets = prompts(task as Task, "Check").map((q) => q.max_tokens);
  for (const [view, v] of row.reads.entries()) {
    if (
      !Number.isInteger(v.tokens) ||
      v.tokens < 0 ||
      v.tokens > budgets[view] ||
      !Array.isArray(v.margins) ||
      !Array.isArray(v.logprobs) ||
      v.tokens !== v.margins.length ||
      v.tokens !== v.logprobs.length ||
      !Number.isFinite(v.seconds) ||
      v.seconds < 0 ||
      v.margin !== (v.tokens ? Math.min(...v.margins) : null) ||
      typeof v.text !== "string" ||
      (v.tokens === 0 && v.text !== "") ||
      v.prefixCached !== (view === 1 || previousImage === sha256) ||
      v.truncated !== (v.tokens === budgets[view]) ||
      !v.margins.every((m) => Number.isFinite(m) && m >= 0) ||
      !v.logprobs.every((p, i) => possibleLogprob(p, v.margins[i]))
    )
      throw Error("Bad trace: " + id);
  }
}
