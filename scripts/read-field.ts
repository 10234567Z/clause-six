/** Offline native reading of one user-selected field. There is no answer key
 * for a new image. Only the question, token budgets and crop go to Patram. */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { repository, revision } from "../reader/browser/weights.ts";
import { deskValue, questions, type Field } from "../src/desk/draft.ts";
import { assess, fieldGap, prompts } from "../src/reading/protocol.ts";
import { nativeReading, privateDirectory, sha, type RecordRow } from "./infer.ts";
import { trace } from "./traces.ts";

function help() {
  return [
    "Usage: node scripts/read-field.ts FIELD IMAGE",
    "Supply an opaque still JPEG, WebP or PNG (≤8 bits per channel) with heading and units.",
    "Use a regular file up to 32 MiB and 20 million pixels.",
    "Offline only. For one-time setup, see reader/README-native.md.",
    ...Object.entries(questions).map(([field, spec]) => `  ${field.padEnd(14)} ${spec.title}`),
  ].join("\n");
}

export function fieldResult(field: Field, raw: string) {
  const result = JSON.parse(raw);
  const digest = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
  if (
    result.revision !== revision ||
    !digest(result.imageSha256) ||
    !digest(result.rgbSha256) ||
    !Array.isArray(result.reads) ||
    result.reads.length !== 2
  )
    throw Error("Invalid field evidence");
  const { title, target, task, question } = questions[field];
  const queries = prompts(task, question);
  const read = (n: 0 | 1) => nativeReading(result.reads[n], `0-${n}`, queries[n].max_tokens, field);
  const reads: RecordRow["reads"] = [read(0), read(1)];
  const promptHash = sha(JSON.stringify(queries));
  const spec = { id: field, task, sha256: result.imageSha256, promptHash };
  trace({ ...spec, reads }, spec);
  const verdict = assess(task, reads);
  return {
    field,
    title,
    ...verdict,
    target,
    deskValue: verdict.answer === null ? null : deskValue(field, verdict.answer),
    minimumGap: fieldGap(task),
    model: { repository, revision },
    imageSha256: result.imageSha256,
    rgbSha256: result.rgbSha256,
    promptHash,
    queries,
    reads,
  };
}

function readField(field: Field, image: string) {
  const cwd = resolve(import.meta.dirname, "..");
  const home = homedir();
  const deps = process.env.PATRAM_DEPS || join(home, ".cache/clause-six/reader");
  const threads = process.env.PATRAM_THREADS || "6";
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    PATH: process.env.PATH,
    HOME: home,
    LC_ALL: "C.UTF-8",
    PYTHONPATH: deps,
    PATRAM_DEPS: deps,
    PATRAM_THREADS: threads,
    OPENBLAS_NUM_THREADS: threads,
    TOKENIZERS_PARALLELISM: "false",
  };
  const setup = spawnSync("sh", ["reader/native/setup.sh", "--offline-check"], {
    env,
    cwd,
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (setup.status !== 0) throw Error("Offline runtime check failed");
  privateDirectory(join(home, ".cache/clause-six-model"));
  const { task, question } = questions[field];
  // The worker starts in the checkout. Prefix the caller's directory without
  // simplifying `..`: Linux must follow each intermediate link before it
  // processes the next component, and the final file must pass O_NOFOLLOW.
  const path = isAbsolute(image) ? image : `${process.cwd()}/${image}`;
  const run = spawnSync("python3", ["-Bs", "reader/native/field.py"], {
    cwd,
    env,
    input: JSON.stringify({ image: path, queries: prompts(task, question) }),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });
  if (run.status !== 0) throw Error("Native field reading failed");
  return fieldResult(field, run.stdout);
}

if (import.meta.main) {
  const [field, image, ...rest] = process.argv.slice(2);
  if (field === "--help" && image === undefined) {
    console.log(help());
  } else if (!field || !image || rest.length || !Object.hasOwn(questions, field)) {
    console.error(help());
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(readField(field as Field, image)));
    } catch {
      // An execution error is not an abstention. Do not emit a partial verdict,
      // image path, worker response or traceback to downstream users.
      console.error("No field result. Check the local image, native runtime and cached checkpoint.");
      process.exitCode = 1;
    }
  }
}
