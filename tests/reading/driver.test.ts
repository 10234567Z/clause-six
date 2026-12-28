import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { infer, lines, type RecordRow } from "../../scripts/infer.ts";
import { prompts } from "../../src/reading/protocol.ts";
import { replay, serialize } from "../../scripts/analysis.ts";
import { subsets, type Subset } from "../../scripts/traces.ts";

test("replay never reports success for a skipped or unknown scope", () => {
  for (const scopes of [[], ["stress", "unknown"], ["chart", "chart"]])
    assert.throws(() => replay(scopes as Subset[]), /distinct evaluation scopes/);
  const result = spawnSync(process.execPath, ["scripts/score.ts", "evidence", "public", "chart"], {
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Usage: node scripts\/score.ts/);
  assert.equal(result.stdout, "");
});

test("the driver refuses duplicate switches and multiple scopes before setup", () => {
  for (const args of [
    ["public", "chart"],
    ["records", "all"],
    ["all", "all"],
    ["--prepared", "/first", "--prepared", "/second", "stress"],
    ["--prepare-only", "--prepare-only"],
    ["--spot", "work-02-stress", "--spot", "work-02-clean", "stress"],
  ]) {
    const run = spawnSync("sh", ["scripts/evaluate.sh", ...args], {
      env: { ...process.env, XDG_CACHE_HOME: ".", PATRAM_DEPS: "." },
      encoding: "utf8",
    });
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /Usage: npm run evaluate/);
    assert.equal(run.stdout, "");
  }
  for (const args of [
    ["scripts/benchmark.ts", "evaluation", "stress", "filing"],
    ["scripts/spot.ts", "--reference", "stress", "work-02-stress", "work-02-clean"],
    ["scripts/check-sources.ts", "evidence/records", "all"],
    ["scripts/check-sources.ts", "--compare"],
    ["scripts/check-sources.ts", "--compare", "--compare"],
    ["scripts/check-sources.ts", "--compare", "records", "extra"],
    ["scripts/check-sources.ts", "--unknown"],
  ]) {
    const run = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Usage:|one field ID/);
    assert.equal(run.stdout, "");
  }
});

test("public case comparison checks both answers and verdicts independently of timing", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-records-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "predictions.jsonl");
  const raw = readFileSync("evidence/records/predictions.jsonl", "utf8");
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/check-sources.ts", ...args], { encoding: "utf8" });
  const compare = (edit: (rows: RecordRow[]) => void) => {
    const rows = lines<RecordRow>(raw);
    edit(rows);
    writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    const result = run("--compare", folder);
    assert.ok(!(result.stderr + result.stdout).includes(folder));
    return result;
  };
  assert.match(run().stdout, /8\/8 accepted answers match/);
  assert.notEqual(run("--compare", "./evidence/records").status, 0);
  const drift = compare(([row]) => {
    const read = row.reads[0];
    read.seconds = Number((read.seconds + 3).toFixed(3));
    read.margin = read.margins[0] += 0.00001;
    read.logprobs[0] -= 0.00001;
  });
  assert.equal(drift.status, 0, drift.stderr);
  assert.match(drift.stdout, /match the archive/);

  for (const [i, view] of ["first", "second"].entries()) {
    const changed = compare(([row]) => {
      row.reads[i].text += " ";
    });
    assert.equal(changed.status, 1);
    assert.equal(changed.stdout, "");
    assert.equal(changed.stderr.trim(), `Archive mismatch for molvan-value: ${view}.text`);
  }
  const wrong = compare(([row]) => {
    for (const read of row.reads) read.text = "3.99";
  });
  assert.equal(wrong.status, 1);
  assert.doesNotMatch(wrong.stderr + wrong.stdout, /3\.99/);
  const normal = run(folder);
  assert.equal(normal.status, 0);
  assert.match(normal.stdout, /7\/8 accepted answers match/);
  assert.doesNotMatch(normal.stdout, /match the archive/);

  const weak = compare((rows) => {
    const read = rows.at(-1)!.reads[0];
    read.margin = read.margins[1] = 1.99;
    read.logprobs[1] = -0.2;
  });
  assert.equal(weak.status, 1);
  assert.match(weak.stderr, /january-rate: status, reason, answer/);
  const truncated = compare(([row]) => {
    const read = row.reads[1];
    read.tokens = prompts(row.task, "Check")[1].max_tokens;
    read.truncated = true;
    read.margins = Array(read.tokens).fill(read.margin);
    read.logprobs = Array(read.tokens).fill(read.logprobs[0]);
  });
  assert.equal(truncated.status, 1);
  assert.match(truncated.stderr, /second\.truncated/);
  const invalid = compare((rows) => rows.pop());
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /validate/);
  assert.equal(run(folder).status, 1);
});

test("a later missing set or occupied output stops the whole run before the first field", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-preflight-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = () => spawnSync(process.execPath, ["scripts/benchmark.ts", folder], { encoding: "utf8" });
  const late = subsets.at(-1)!;
  for (const name of subsets.slice(0, -1)) mkdirSync(join(folder, name));
  const missing = run();
  assert.notEqual(missing.status, 0);
  assert.ok(missing.stderr.includes(join(folder, late)));
  mkdirSync(join(folder, late));
  const collision = join(folder, late, "predictions.jsonl");
  const unrelated = join(folder, "must-not-exist");
  symlinkSync(unrelated, collision);
  const blocked = run();
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /Existing output:/);
  assert.ok(blocked.stderr.includes(collision));
  assert.equal(existsSync(unrelated), false);
  for (const name of subsets.slice(0, -1))
    assert.equal(existsSync(join(folder, name, "predictions.jsonl")), false);
});

test("a full evaluation rejects old Node and unsafe cache paths before creating a run", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-host-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const version = join(folder, "old.cjs");
  writeFileSync(version, 'Object.defineProperty(process.versions, "node", {value:"24.13.0"});');
  const run = (env: Record<string, string>) =>
    spawnSync("sh", ["scripts/evaluate.sh"], {
      env: {
        ...process.env,
        HOME: folder,
        PATRAM_DEPS: join(folder, "deps"),
        XDG_CACHE_HOME: folder,
        ...env,
      },
      encoding: "utf8",
    });
  const old = run({ NODE_OPTIONS: `--require="${version}"` });
  assert.notEqual(old.status, 0);
  assert.match(old.stderr, /Use Node.js 24\.14\.0 or newer/);
  const home = join(folder, "linked");
  mkdirSync(join(home, ".cache"), { recursive: true });
  symlinkSync(realpathSync("."), join(home, ".cache", "clause-six-model"), "dir");
  const linked = run({ HOME: home });
  assert.notEqual(linked.status, 0);
  assert.match(linked.stderr, /Keep the model cache outside the checkout/);
  for (const trial of [old, linked]) assert.doesNotMatch(trial.stdout, /New evaluation directory/);
});

test("the driver ignores commands appended during inference and preserves failures", (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "clause-six-append-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, "checkout");
  const driver = join(root, "scripts/evaluate.sh");
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "reader/native"), { recursive: true });
  writeFileSync(join(root, "reader/native/setup.sh"), '[ "$1" = --offline-check ]\n');
  writeFileSync(join(folder, "python3"), '#!/bin/sh\n[ "$3" = --offline ]\n', { mode: 0o700 });
  writeFileSync(
    join(folder, "node"),
    `#!/bin/sh
set -eu
[ "$1" = -e ] && exit 0
[ "$#" = 3 ] && [ "$2" = "$HOME" ] && [ "$3" = stress ] || exit 99
echo "$1" >&2
case "$1" in
    scripts/benchmark.ts)
        echo 'echo appended >&2' >> scripts/evaluate.sh
        exit "$BENCHMARK" ;;
    scripts/score.ts) exit "$SCORE" ;;
    *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  for (const [BENCHMARK, SCORE] of [
    ["0", "0"],
    ["17", "0"],
    ["0", "23"],
  ]) {
    copyFileSync("scripts/evaluate.sh", driver);
    const result = spawnSync("sh", [driver, "--prepared", folder, "stress"], {
      cwd: root,
      env: { NODE_ENV: "test", HOME: folder, PATH: `${folder}:${process.env.PATH}`, BENCHMARK, SCORE },
      encoding: "utf8",
    });
    assert.equal(result.status, Number(BENCHMARK) || Number(SCORE), result.stderr);
    assert.match(readFileSync(driver, "utf8"), /echo appended >&2\n$/);
    assert.equal(
      result.stderr,
      "scripts/benchmark.ts\n" + (BENCHMARK === "0" ? "scripts/score.ts\n" : ""),
    );
  }
});

test("only input preparation skips the model cache check", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-prepare-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, "checkout");
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "reader/native"), { recursive: true });
  copyFileSync("scripts/evaluate.sh", join(root, "scripts/evaluate.sh"));
  writeFileSync(join(root, "reader/native/setup.sh"), '[ "$1" = --evaluation ]\n');
  writeFileSync(join(root, "scripts/spot.ts"), 'console.log("verified", process.argv[3]);\n');
  writeFileSync(join(folder, "python3"), '#!/bin/sh\n[ "$1" = -Bs ]\n', { mode: 0o700 });
  mkdirSync(join(folder, ".cache"));
  symlinkSync(root, join(folder, ".cache/clause-six-model"), "dir");
  const run = (...args: string[]) =>
    spawnSync("sh", ["scripts/evaluate.sh", ...args], {
      cwd: root,
      env: {
        NODE_ENV: "test",
        HOME: folder,
        XDG_CACHE_HOME: folder,
        PATH: `${folder}:${process.env.PATH}`,
      },
      encoding: "utf8",
    });
  const prepared = run("--prepare-only", "stress");
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.match(prepared.stdout, /verified stress/);
  for (const args of [["stress"], ["--check"], ["--prepared", folder, "stress"]]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Keep the model cache outside the checkout/);
  }
});

test("prerequisite checks never call the downloader or use Python with assertions off", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-no-download-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "curl"), "#!/bin/sh\necho 'unexpected download' >&2\nexit 99\n", {
    mode: 0o700,
  });
  const result = spawnSync("sh", ["scripts/evaluate.sh", "--check"], {
    env: {
      ...process.env,
      HOME: folder,
      XDG_CACHE_HOME: folder,
      PATRAM_DEPS: join(folder, "deps"),
      PATH: `${folder}:${process.env.PATH}`,
      PYTHONOPTIMIZE: "1",
    },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PYTHONOPTIMIZE|CPython 3\.14|Required command not found/);
  assert.doesNotMatch(result.stderr + result.stdout, /unexpected download|New evaluation directory/);
});

test("host checks reject unusable cache paths without creating directories", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-directory-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const block = join(folder, "file");
  const cache = join(folder, "new");
  writeFileSync(block, "keep");
  const env = { ...process.env, HOME: folder, XDG_CACHE_HOME: cache, PATRAM_DEPS: join(cache, "deps") };
  for (const [overrides, reason] of [
    [{ XDG_CACHE_HOME: block }, /accessible directory for downloaded inputs/],
    [{ PATRAM_DEPS: `${cache}:other` }, /without a colon/],
  ] as const) {
    const result = spawnSync("sh", ["scripts/evaluate.sh", "--check"], {
      env: { ...env, ...overrides },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.equal(existsSync(cache), false);
  }
  assert.equal(readFileSync(block, "utf8"), "keep");
});

test("offline inference detects a missing runtime before reading any weights or writing answers", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "clause-six-runtime-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const env = {
    ...process.env,
    HOME: folder,
    XDG_CACHE_HOME: folder,
    PATRAM_DEPS: join(folder, "deps"),
  };
  const run = (args: string[], extra = {}) =>
    spawnSync("sh", ["scripts/evaluate.sh", ...args], {
      env: { ...env, ...extra },
      encoding: "utf8",
    });
  // The web app and offline score replay do not require the native Linux host.
  if (run(["--check"]).status !== 0) return t.skip("Unsupported native CPU host");
  assert.match(run(["--check"], { PYTHONSAFEPATH: "1" }).stderr, /PYTHONSAFEPATH/);
  assert.match(run(["--check"], { PATRAM_THREADS: "0" }).stderr, /PATRAM_THREADS/);
  const result = run(["--prepared", folder, "stress"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Native runtime unavailable/);
  assert.doesNotMatch(result.stdout, /Using prepared inputs/);
  for (const name of [".cache", "deps", "stress"]) assert.equal(existsSync(join(folder, name)), false);
});

test("spot preflight verifies the ID before installing dependencies or launching Patram", () => {
  const result = spawnSync("sh", ["scripts/evaluate.sh", "--spot", "no-such-id", "public"], {
    env: { ...process.env, XDG_CACHE_HOME: "." },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Choose an archived ID/);
  assert.doesNotMatch(result.stdout, /New evaluation directory/);
  const checked = execFileSync(
    process.execPath,
    ["scripts/spot.ts", "--reference", "stress", "work-02-stress"],
    { encoding: "utf8" },
  );
  assert.match(checked, /verified archived response file and ID/);
});

test("the driver and scorer cannot store private results in the checkout", () => {
  const root = realpathSync(".");
  for (const [bin, args] of [
    ["sh", ["scripts/evaluate.sh", "--prepared", root, "stress"]],
    ["sh", ["scripts/evaluate.sh", "--prepare-only", "public"]],
    [process.execPath, ["scripts/score.ts", "./evidence", "stress"]],
  ] as const) {
    const result = spawnSync(bin, args, {
      env: { ...process.env, XDG_CACHE_HOME: root },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /outside the checkout/);
    assert.doesNotMatch(result.stdout, /New evaluation directory/);
  }
});

test("an external run cannot follow an output link into another directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "clause-six-check-"));
  try {
    const data = join(dir, "stress");
    symlinkSync(realpathSync("evaluation/stress"), data, "dir");
    await assert.rejects(infer(data, [], join(data, "predictions.jsonl")), /outside the checkout/);
    rmSync(data);
    mkdirSync(data);
    for (const [source, name] of [
      ["evaluation", "inputs.jsonl"],
      ["evidence", "predictions.jsonl"],
    ]) {
      symlinkSync(realpathSync(`${source}/stress/${name}`), join(data, name));
    }
    const report = join(dir, "stress-scores.json");
    const unrelated = join(dir, "other.txt");
    writeFileSync(unrelated, "keep");
    symlinkSync(unrelated, report);
    execFileSync(process.execPath, ["scripts/score.ts", dir, "stress"]);
    assert.equal(readFileSync(unrelated, "utf8"), "keep");
    assert.equal(readFileSync(report, "utf8"), serialize(replay(["stress"]).data));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
