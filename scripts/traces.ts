import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prompts, type Task } from "../src/reading/protocol.ts";
import { type RecordRow, type Item, lines, sha } from "./infer.ts";
import { frozen } from "./references.ts";

export { frozen };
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

export function checkIdentity(row: RecordRow, expected: ReturnType<typeof bind>) {
  const { id, task, sha256, promptHash } = expected;
  if (row?.id !== id || row.task !== task || row.sha256 !== sha256 || row.promptHash !== promptHash)
    throw Error(`Mismatched trace: ${id}`);
}

export function trace(row: RecordRow, expected: ReturnType<typeof bind>, previousImage?: string) {
  checkIdentity(row, expected);
  const { id, task, sha256 } = expected;
  if (!Array.isArray(row.reads) || row.reads.length !== 2) throw Error(`Missing view: ${id}`);
  // The task fixes both token budgets, regardless of the text of the question.
  const budgets = prompts(task as Task, "Check").map((q) => q.max_tokens);
  for (const [view, v] of row.reads.entries()) {
    // The native reader writes seconds rounded to three decimal places. Round
    // the product first: 1.001 * 1000 need not be an integer in binary64.
    const milliseconds = Math.round(v.seconds * 1000);
    if (
      !Number.isInteger(v.tokens) ||
      v.tokens < 0 ||
      v.tokens > budgets[view] ||
      !Array.isArray(v.margins) ||
      !Array.isArray(v.logprobs) ||
      v.tokens !== v.margins.length ||
      v.tokens !== v.logprobs.length ||
      !Number.isSafeInteger(milliseconds) ||
      milliseconds < 0 ||
      v.seconds !== milliseconds / 1000 ||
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
