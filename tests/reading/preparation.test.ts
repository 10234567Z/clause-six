import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { replay } from "../../scripts/analysis.ts";
import { sha } from "../../scripts/infer.ts";

function sandbox(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "clause-six-preparation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "reader/native"), { recursive: true });
  return dir;
}

test("extracted scripts work without execute bits and source checks precede checkpoint setup", (t) => {
  const dir = sandbox(t);
  const checkout = join(dir, "checkout");
  mkdirSync(join(checkout, "scripts"), { recursive: true });
  mkdirSync(join(checkout, "reader/native"), { recursive: true });
  copyFileSync("scripts/evaluate.sh", join(checkout, "scripts/evaluate.sh"));
  writeFileSync(join(checkout, "reader/native/setup.sh"), 'echo "$1"\n', { mode: 0o600 });
  writeFileSync(join(dir, "python3"), '#!/bin/sh\necho "$2 $3"\n', { mode: 0o700 });
  writeFileSync(
    join(dir, "node"),
    '#!/bin/sh\nif [ "$1" != -e ]; then echo "$1"; fi\nif [ "$1" = "$FAIL" ]; then exit 9; fi\n',
    { mode: 0o700 },
  );
  const run = (args: string[], fail = "") => {
    const result = spawnSync("sh", ["scripts/evaluate.sh", ...args], {
      cwd: checkout,
      env: { NODE_ENV: "test", HOME: dir, PATH: `${dir}:${process.env.PATH}`, FAIL: fail },
      encoding: "utf8",
    });
    assert.equal(result.status, fail ? 9 : 0, result.stderr);
    return result.stdout;
  };
  assert.equal(run(["--check"]), "--check\n");
  assert.doesNotMatch(run(["--prepare-only", "records"]), /fetch\.py/);
  assert.doesNotMatch(run(["records"], "scripts/spot.ts"), /fetch\.py/);
  assert.match(run(["records"]), /sources\.py --out\nscripts\/spot.ts\nreader\/native\/fetch.py/);
  const offline = run(["--prepared", dir, "records"]);
  assert.match(offline, /--offline-check[\s\S]*fetch.py --offline/);
  assert.doesNotMatch(offline, /sources\.py/);

  writeFileSync(join(dir, "reader/native/run.sh"), "echo stub >&2\n", { mode: 0o600 });
  const module = new URL("../../scripts/infer.ts", import.meta.url);
  const stub = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `import { infer } from "${module}"; await infer(".", [], "out");`],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(stub.status, 0, stub.stderr);
  assert.match(stub.stderr, /stub/);
});

test("prepared and benchmark runs reject changed table and chart prompts before the reader", (t) => {
  const dir = sandbox(t);
  writeFileSync(join(dir, "reader/native/run.sh"), "exit 99\n");
  const first = join(dir, "stress");
  mkdirSync(first);
  writeFileSync(join(first, "image"), "pixels");
  const image = { image: "image", question: "Changed question?", sha256: sha("pixels") };
  const earlier = JSON.stringify({ id: "first", task: "rupees", ...image }) + "\n";
  writeFileSync(join(first, "inputs.jsonl"), earlier);
  for (const [scope, task, id] of [
    ["public", "fact", "fact-000"],
    ["public", "number", "number-000"],
    ["chart", "chart", "chart-0618"],
  ]) {
    const root = join(dir, scope);
    mkdirSync(root, { recursive: true });
    mkdirSync(join(dir, "evaluation", scope), { recursive: true });
    const register = `evaluation/${scope}/prompts.json`;
    copyFileSync(register, join(dir, register));
    const item = { id, task, ...image };
    const manifest = JSON.stringify(item) + "\n";
    writeFileSync(join(root, item.image), "pixels");
    writeFileSync(join(root, "inputs.jsonl"), manifest);
    // Put a valid set first. Pin synthetic inputs only in this child, retaining both
    // the actual prompt register and its digest. No private benchmark questions needed.
    const traces = new URL("../../scripts/traces.ts", import.meta.url);
    const preload = `
      import { frozen, subsets } from "${traces}";
      frozen.stress = "${sha(earlier)}";
      frozen.${scope} = "${sha(manifest)}";
      subsets.splice(0, subsets.length, "stress", "${scope}");
    `;
    for (const entry of ["spot", "benchmark"]) {
      const result = spawnSync(
        process.execPath,
        [
          "--import",
          `data:text/javascript,${encodeURIComponent(preload)}`,
          resolve(`scripts/${entry}.ts`),
          dir,
          "all",
        ],
        { cwd: dir, encoding: "utf8" },
      );
      assert.notEqual(result.status, 0);
      assert.ok(result.stderr.includes(`Frozen prompt mismatch: ${scope}/${id}`), result.stderr);
      assert.equal(existsSync(join(first, "predictions.jsonl")), false);
      assert.equal(existsSync(join(root, "predictions.jsonl")), false);
    }
  }
});

test("published table and chart comparisons still match the frozen report", () => {
  replay(["public", "chart"]);
});
