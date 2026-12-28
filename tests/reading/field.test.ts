import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { revision } from "../../reader/browser/weights.ts";
import { fieldResult } from "../../scripts/read-field.ts";
import { publishedRows } from "../../scripts/traces.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { deskValue, questions } from "../../src/desk/draft.ts";
import { prompts } from "../../src/reading/protocol.ts";

// Exercise the single-field wire format using saved token streams. Each CLI
// invocation starts with an empty image cache, unlike the batch paths.
function reply(scope: "records" | "stress", id: string) {
  const row = publishedRows(scope).find((r) => r.id === id)!;
  return {
    revision,
    imageSha256: row.sha256,
    rgbSha256: "1".repeat(64),
    reads: row.reads.map((r, i) => ({
      id: `0-${i}`,
      text: r.text,
      tokens: r.tokens,
      seconds: r.seconds,
      token_margins: r.margins,
      token_logprobs: r.logprobs,
      min_margin: r.margin,
      prefix_cached: i === 1,
    })),
  };
}

test("field results recover the public case verdicts, prompts and units without reference checks", () => {
  const rows = publishedRows("records");
  for (const [i, { id, field, assessment }] of sourceTraces().entries()) {
    const result = fieldResult(field, JSON.stringify(reply("records", id)));
    const { status, reason, values, answer } = result;
    assert.deepEqual({ status, reason, values, answer }, assessment);
    assert.equal(result.promptHash, rows[i].promptHash);
    assert.equal(result.imageSha256, rows[i].sha256);
    assert.equal(result.deskValue, answer === null ? null : deskValue(field, answer));
    assert.equal(result.minimumGap, ["millions", "year"].includes(field) ? 0 : 2);
    if (field === "millions") {
      assert.equal(answer, "3.98");
      assert.equal(result.target, "gross");
      assert.equal(result.deskValue, "3980000");
    }
    if (id === "january-three") {
      assert.equal(status, "review");
      assert.deepEqual(values, ["240000", "2400000"]);
      assert.equal(result.deskValue, null);
    }
  }
  const erased = fieldResult("gross", JSON.stringify(reply("stress", "work-05-stress")));
  assert.equal(erased.status, "abstain");
  assert.deepEqual(erased.values, []);
  assert.equal(erased.answer, null);
  assert.equal(erased.deskValue, null);
});

test("a field never accepts a missing, misordered, inconsistent or incomplete pair", () => {
  const example = () => reply("records", "molvan-value");
  for (const edit of [
    (r: ReturnType<typeof example>) => r.reads.reverse(),
    (r: ReturnType<typeof example>) => r.reads.pop(),
    (r: ReturnType<typeof example>) => (r.reads[0].token_logprobs[0] = 1),
    (r: ReturnType<typeof example>) => (r.reads[0].prefix_cached = true),
    (r: ReturnType<typeof example>) => (r.reads[1].prefix_cached = false),
    (r: ReturnType<typeof example>) => (r.reads[0].seconds = -1),
    (r: ReturnType<typeof example>) => (r.reads[0].min_margin = null),
    (r: ReturnType<typeof example>) => (r.revision = "unknown"),
    (r: ReturnType<typeof example>) => (r.rgbSha256 = ""),
    (r: ReturnType<typeof example>) => (r.imageSha256 = ""),
  ]) {
    const value = example();
    edit(value);
    assert.throws(() => fieldResult("millions", JSON.stringify(value)));
  }
  const value = example();
  const end = value.reads[1];
  const n = prompts("decimal", questions.millions.question)[1].max_tokens;
  end.tokens = n;
  end.token_margins = Array(n).fill(end.min_margin);
  end.token_logprobs = Array(n).fill(-Math.log1p(Math.exp(-end.min_margin!)));
  const partial = fieldResult("millions", JSON.stringify(value));
  assert.equal(partial.reads[1].truncated, true);
  assert.equal(partial.reason, "incomplete");
  assert.equal(partial.status, "review");
  assert.equal(partial.answer, null);
});

test("CLI separates help, offline startup failure and a single JSON answer", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "clause-six-field-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [resolve("scripts/read-field.ts"), ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { NODE_ENV: "test", HOME: dir, PATH: `${dir}:${process.env.PATH}` },
    });
  const help = run("--help");
  assert.equal(help.status, 0);
  for (const spec of Object.values(questions)) assert.ok(help.stdout.includes(spec.title));
  const image = "private request.png";
  for (const args of [[], ["three"], ["__proto__", image], ["one", image, "extra"]]) {
    const invalid = run(...args);
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /Usage:/);
  }
  // Stand in for the native processes. No installed packages or weights.
  const shell = join(dir, "sh");
  writeFileSync(shell, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const failure = run("three", image);
  assert.equal(failure.status, 1);
  assert.equal(failure.stdout, "");
  assert.doesNotMatch(failure.stderr, /private request/);
  mkdirSync(join(dir, ".cache/clause-six-model"), { recursive: true });
  writeFileSync(shell, '#!/bin/sh\n[ "$*" = "reader/native/setup.sh --offline-check" ]\n');
  writeFileSync(
    join(dir, "python3"),
    `#!/bin/sh
set -eu
[ "$*" = "-Bs reader/native/field.py" ]
cat > "$HOME/request"
cat "$HOME/reply"
`,
    { mode: 0o700 },
  );
  const file = join(dir, "reply");
  const raw = reply("records", "january-three");
  writeFileSync(file, JSON.stringify(raw));
  const success = run("three", image);
  assert.equal(success.status, 0, success.stderr);
  assert.equal(success.stdout.trim().split("\n").length, 1);
  assert.doesNotMatch(success.stdout + success.stderr, /private request/);
  assert.deepEqual(JSON.parse(success.stdout), fieldResult("three", JSON.stringify(raw)));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "request"), "utf8")), {
    image: join(dir, image),
    queries: prompts("threshold", questions.three.question),
  });
  // A lexical collapse of `..` here would select the unrelated file in dir.
  mkdirSync(join(dir, "records/subdir"), { recursive: true });
  symlinkSync("records/subdir", join(dir, "link"));
  writeFileSync(join(dir, image), "unrelated");
  writeFileSync(join(dir, "records", image), "selected");
  for (const prefix of ["", `${dir}/`]) {
    const userPath = `${prefix}link/../${image}`;
    assert.equal(run("three", userPath).status, 0);
    const request = JSON.parse(readFileSync(join(dir, "request"), "utf8"));
    assert.equal(readFileSync(request.image, "utf8"), "selected");
  }
  assert.equal(run("three", `missing/../${image}`).status, 0);
  const missing = JSON.parse(readFileSync(join(dir, "request"), "utf8"));
  assert.throws(() => readFileSync(missing.image), { code: "ENOENT" });
  writeFileSync(file, `{"text":"${image}"`);
  const malformed = run("three", image);
  assert.equal(malformed.status, 1);
  assert.equal(malformed.stdout, "");
  assert.doesNotMatch(malformed.stderr, /private request/);
});
