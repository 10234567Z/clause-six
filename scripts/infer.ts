import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { prompts, type Task, type Reading } from "../src/reading/protocol.ts";
import { referenceFile, sha } from "./references.ts";

export type Item = { id: string; task: Task; image: string; sha256: string; question: string };
export type Response = Reading & {
  prefixCached: boolean;
  margins: number[];
  logprobs: number[];
};
export type RecordRow = {
  id: string;
  task: Task;
  sha256: string;
  promptHash: string;
  reads: [Response, Response];
};
export { sha };
export function lines<T>(text: string): T[] {
  return text
    .trimEnd()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s) as T);
}

/** Check the actual directory of each new file, including a prepared
 * dataset that could itself be a link under a private run directory. */
export function privateDirectory(dir: string) {
  const checkout = realpathSync(resolve(import.meta.dirname, ".."));
  const output = realpathSync(dir);
  if (output === checkout || output.startsWith(checkout + sep))
    throw Error("Use a private directory outside the checkout for evaluation output.");
  return output;
}

export function verifyInputs(root: string, expected?: string) {
  const raw = readFileSync(resolve(root, "inputs.jsonl"), "utf8");
  if (expected && sha(raw) !== expected) throw Error(`Inputs changed in ${root}`);
  const inputs = lines<Item>(raw);
  if (!inputs.length || new Set(inputs.map((i) => i.id)).size !== inputs.length)
    throw Error("Bad input IDs");
  const registers: Partial<Record<"public" | "chart", Record<string, string>>> = {};
  for (const item of inputs) {
    const path = resolve(root, item.image);
    if (!path.startsWith(resolve(root) + sep) || sha(readFileSync(path)) !== item.sha256)
      throw Error(`Image mismatch: ${item.id}`);
    const pair = prompts(item.task, item.question);
    const scope =
      item.task === "chart" ? "chart" : ["fact", "number"].includes(item.task) ? "public" : null;
    if (scope) {
      const hashes = (registers[scope] ??= JSON.parse(referenceFile(`${scope}/prompts.json`)));
      if (sha(JSON.stringify(pair)) !== hashes[item.id])
        throw Error(`Frozen prompt mismatch: ${scope}/${item.id}`);
    }
  }
  return inputs;
}

/** A new output file for each run. A failed request stops the run; a partial trace cannot be scored. */
export async function infer(root: string, inputs: Item[], output: string) {
  privateDirectory(dirname(output));
  writeFileSync(output, "", { flag: "wx", mode: 0o600 });
  const child = spawn("sh", [resolve("reader/native/run.sh")], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const done = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const reader = createInterface({ input: child.stdout });
  const next = reader[Symbol.asyncIterator]();
  try {
    for (const [index, item] of inputs.entries()) {
      const queries = prompts(item.task, item.question);
      const results: Response[] = [];
      for (const [view, q] of queries.entries()) {
        const id = `${index}-${view}`;
        child.stdin.write(
          JSON.stringify({ id, image: resolve(root, item.image), ...q, confidence: true }) + "\n",
        );
        const line = await next.next();
        if (line.done) throw Error(`Reader stopped at ${item.id}, view ${view + 1}`);
        const r = JSON.parse(line.value);
        if (r.error || r.id !== id) throw Error(`${item.id}: ${r.error ?? "unexpected response"}`);
        if (
          typeof r.text !== "string" ||
          !Number.isInteger(r.tokens) ||
          r.tokens > q.max_tokens ||
          r.token_margins?.length !== r.tokens ||
          r.token_logprobs?.length !== r.tokens ||
          r.min_margin !== (r.tokens === 0 ? null : Math.min(...r.token_margins))
        )
          throw Error(`Invalid token trace for ${item.id}`);
        results.push({
          text: r.text,
          tokens: r.tokens,
          seconds: r.seconds,
          margin: r.min_margin,
          truncated: r.tokens === q.max_tokens,
          prefixCached: r.prefix_cached,
          margins: r.token_margins,
          logprobs: r.token_logprobs,
        });
      }
      const row: RecordRow = {
        id: item.id,
        task: item.task,
        sha256: item.sha256,
        promptHash: sha(JSON.stringify(queries)),
        reads: [results[0], results[1]],
      };
      appendFileSync(output, JSON.stringify(row) + "\n");
      console.log(
        `${index + 1}/${inputs.length} ${item.id} ${results.map((r) => r.seconds + "s").join(" + ")}`,
      );
    }
  } finally {
    child.stdin.end();
    reader.close();
    const code = await done;
    if (code !== 0) throw Error(`Reader exit ${code}`);
  }
}
