import { writeFileSync } from "node:fs";
import { inputsFor } from "./traces.ts";

// Rebuild without publishing benchmark questions or images.
const root = process.argv[2];
if (!root) throw Error("Usage: node scripts/bind-prompts.ts EVALUATION_DIRECTORY");
const index = Object.fromEntries(inputsFor(root, "public").map((r) => [r.id, r.promptHash]));
writeFileSync("evaluation/public/prompts.json", JSON.stringify(index, null, 2) + "\n");
