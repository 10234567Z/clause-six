import { writeFileSync } from "node:fs";
import { inputsFor } from "./traces.ts";

// Rebuild without publishing benchmark questions or images.
const root = process.argv[2];
if (!root) throw Error("Usage: node scripts/bind-prompts.ts EVALUATION_DIRECTORY");
for (const name of ["public", "chart"] as const) {
  const index = Object.fromEntries(inputsFor(root, name).map((r) => [r.id, r.promptHash]));
  writeFileSync(`evaluation/${name}/prompts.json`, JSON.stringify(index, null, 2) + "\n");
}
