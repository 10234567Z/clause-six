/** Execute the browser reader in Node against the same memory-mapped checkpoint directory.
 * Input: one 378x378 interleaved RGB file from Pillow; no external text or metadata. */
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { Patram } from "../reader/browser/patram.ts";
import { files, type Source } from "../reader/browser/weights.ts";
import { prompts, type Task } from "../src/reading/protocol.ts";

const [image, task, question, kernel = "fused"] = process.argv.slice(2);
if (!image || !task || !question || !["fused", "simd"].includes(kernel))
  throw Error("Usage: node scripts/check-worker.ts IMAGE.rgb TASK QUESTION [fused|simd]");
const rgb = readFileSync(image);
const sources: Source[] = files.map(({ name, size }) => {
  const file = openSync(join(homedir(), ".cache/clause-six-model", name), "r");
  return {
    read(buf, at) {
      if (at + buf.length > size || readSync(file, buf, 0, buf.length, at) !== buf.length)
        throw Error("Model read failed");
    },
    close() {
      closeSync(file);
    },
  };
});
try {
  const { instance } = await WebAssembly.instantiate(readFileSync(`public/cpu/${kernel}.wasm`));
  const start = performance.now();
  const model = new Patram(instance, sources, (stage, n, total) => {
    if (n === total) console.error(stage, Math.round((performance.now() - start) / 100) / 10, "s");
  });
  model.prepare(rgb);
  for (const query of prompts(task as Task, question))
    console.log(JSON.stringify(model.generate(query)));
} finally {
  for (const source of sources) source.close();
}
