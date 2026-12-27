import { execFileSync, spawnSync } from "node:child_process";
import {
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
import { infer } from "../../scripts/infer.ts";
import { replay, serialize } from "../../scripts/analysis.ts";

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
