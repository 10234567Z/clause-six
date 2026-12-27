/** Compare both tokenizers on private, prepared inputs. No model execution. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Tokenizer } from "../reader/browser/tokenizer.ts";
import { files } from "../reader/browser/weights.ts";
import { prompts } from "../src/reading/protocol.ts";
import { privateDirectory, sha, verifyInputs } from "./infer.ts";
import { frozen, subsets } from "./traces.ts";

const [run, scope = "all", ...extra] = process.argv.slice(2);
if (!run || extra.length || (scope !== "all" && !Object.hasOwn(frozen, scope)))
  throw Error("Usage: node scripts/check-prompts.ts /private/prepared-run [scope]");
const selected = scope === "all" ? subsets : [scope as keyof typeof frozen];
const entries = selected.flatMap((name) => {
  const items = verifyInputs(privateDirectory(join(run, name)), frozen[name]);
  return items.flatMap(({ id, task, question }) =>
    prompts(task, question).map((p, index) => ({ ...p, id, view: index + 1 })),
  );
});

const [file] = files;
const tokenizer = join(homedir(), ".cache/clause-six-model", file.name);
const bytes = readFileSync(tokenizer);
if (sha(bytes) !== file.sha) throw Error("Tokenizer checksum mismatch");
const browser = new Tokenizer(bytes);
// The Python reader passes this entire template to Hugging Face Tokenizers.
// The browser inserts the delimiters and runs byte-level BPE on the text.
const program = String.raw`
import json, sys
from tokenizers import Tokenizer
tok = Tokenizer.from_file(sys.argv[1])
questions = json.load(sys.stdin)
print(json.dumps([tok.encode(f"<|im_start|>user\n{q}<|im_end|>\n<|im_start|>assistant\n").ids
                  for q in questions]))
`;
const ids: number[][] = JSON.parse(
  execFileSync("python3", ["-Bs", "-c", program, tokenizer], {
    input: JSON.stringify(entries.map((e) => e.prompt)),
    encoding: "utf8",
    env: {
      ...process.env,
      PYTHONPATH: process.env.PATRAM_DEPS || join(homedir(), ".cache/clause-six/reader"),
    },
  }),
);
if (ids.length !== entries.length) throw Error("Missing token sequences");
let longest = 0;
for (const [i, { prompt, max_tokens, id, view }] of entries.entries()) {
  const encoded = browser.prompt(prompt);
  if (ids[i].length !== encoded.length || encoded.some((token, j) => ids[i][j] !== token))
    throw Error(`Different token sequences for ${id}, view ${view}`);
  longest = Math.max(longest, encoded.length + max_tokens);
}
if (longest > 197) throw Error("Browser context too short for the longest prompt and answer");
console.log(
  `Identical token sequences for ${entries.length} prompts; at most ${longest}/197 positions including the answer budget.`,
);
