import { resolve } from "node:path";
import { infer, verifyInputs } from "./infer.ts";

if (process.argv.length !== 3) throw Error("Usage: node scripts/read-sources.ts RECORD_DIRECTORY");
const root = resolve(process.argv[2]);
await infer(root, verifyInputs(root), resolve(root, "predictions.jsonl"));
