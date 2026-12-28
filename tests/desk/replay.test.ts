import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Reply } from "../../reader/browser/messages.ts";
import { replayReport } from "../../scripts/check-report.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { emptyWork, insert, manual, openDraft, sourceReference } from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";
import { rebuildReport, reportLimit, ReportProblem } from "../../src/desk/replay.ts";

const time = "2026-12-27T14:00:00.000Z";
const text = (data: unknown) => JSON.stringify(data, null, 2) + "\n";
const references = sourceTraces();

test("a skipped row does not reserve a source or change a later work’s rounding test", () => {
  const draft = openDraft("november", true);
  const work = draft.works[0];
  draft.works = [
    { ...work, count: "no", completion: manual("2030;2040") },
    { ...work, key: 2, completion: manual("09-12-2022") },
  ];
  draft.nextWorkKey = 3;
  draft.convention = "prorated";
  const report = packet(draft, [], time, references);
  assert.equal(report.format, "clause-six/2");
  assert.deepEqual(report.input?.excludedIds, ["Work 1"]);
  assert.deepEqual(
    report.input?.projects.map((p) => p.id),
    ["Work 2"],
  );
  assert.equal(report.draft.works[0].completion.text, "2030;2040");
  assert.equal(report.fieldSources["Work 1"].amountDocument?.page, 238);
  assert(report.result.status === "accept" && report.result.meets);
  assert.equal(report.result.interpretations, 1);
  assert.equal(report.precisionChecks.length, 1);
  assert.equal(report.precisionChecks[0].work, "Work 2");
  assert.equal(report.precisionChecks[0].sensitivity?.canChange, true);
  assert.deepEqual(replayReport(text(report)), JSON.parse(text(report)));
  assert.throws(() => replayReport(text({ ...report, format: "clause-six/1" })), /differs from replay/);
  draft.works[0].count = "unclear";
  const restored = packet(draft, [], time, references);
  assert.equal(restored.result.status, "abstain");
  assert.match(restored.result.reason, /overlaps/);
});

test("old reports still reproduce the original exclusions, including incomplete drafts", () => {
  const draft = openDraft("january", true);
  draft.works[0].count = "no";
  for (const digest of [
    // Exact JSON digests measured on 9c1b470, before exclusions changed.
    "e0c235ab84a8a820240c9151a0a79ec76f35b80fb25cc8c09a586a138966e23e",
    "77f596282d772eea6f9a11555d25789943931aa10cd2a3d998f4bbae1d2ffdd4",
  ]) {
    const old = text(packet(draft, [], time, references, "clause-six/1"));
    assert.equal(createHash("sha256").update(old).digest("hex"), digest);
    assert.equal(text(replayReport(old)), old);
    const current = replayReport(text(packet(draft, [], time, references)));
    assert(current.result.status === "accept" && !current.result.meets);
    assert.equal(current.result.interpretations, 1);
    assert.deepEqual(current.input?.projects, []);
    assert.deepEqual(current.precisionChecks, []);
    draft.works.push({ ...emptyWork(draft.nextWorkKey++), count: "no" });
  }
});

test("shared replay rejects malformed or non-original text without echoing file contents", () => {
  const original = text(packet(openDraft("november"), [], time, references));
  for (const input of [
    '{"private": "secret" invalid}',
    original.replace("{", '{"format":"secret",'),
    original.trimEnd(),
    "\uFEFF" + original,
    original.replace('"draft": {', '"draft": null, "secret": {'),
  ]) {
    assert.throws(
      () => rebuildReport(input, references),
      (err) => {
        assert(err instanceof ReportProblem);
        assert.doesNotMatch(err.message, /private|secret/i);
        return true;
      },
    );
  }
  assert.throws(() => rebuildReport(original, []), /differs from replay/);
  assert.equal(reportLimit, 32 * 1024 * 1024);
  assert.throws(() => rebuildReport(" ".repeat(reportLimit + 1), references), /exceeds 32 MiB/);
});

test("presets allow reordered keys but reject substituted rules and stale approvals", () => {
  const draft = openDraft("january");
  const { text: value, origin } = draft.rules.one;
  draft.rules.one = { origin, text: value };
  const original = text(packet(draft, [], time, references));
  assert.equal(text(rebuildReport(original, references).report), original);
  draft.rules.one = manual(value);
  assert.throws(
    () => rebuildReport(text(packet(draft, [], time, references)), references),
    /Invalid desk/,
  );
  const stale = { ...openDraft(), confirmedSources: ["expired"] };
  assert.throws(
    () => rebuildReport(text(packet(stale, [], time, references)), references),
    /Invalid desk/,
  );
});

test("offline replay recomputes decisions, reviewer assumptions, sensitivity and recorded readings", () => {
  for (const notice of ["custom", "november", "january"] as const) {
    const d = openDraft(notice, true);
    const report = packet(d, [], time, references);
    assert.equal(replayReport(text(report)).result.status, report.result.status);
    if (notice !== "custom") {
      const edited = insert(d, "completion", 1, manual("10-12-2022"));
      edited.convention = "completed";
      const data = packet(edited, [], time, references);
      assert.equal(replayReport(text(data)).partialYearRule.basis, "reviewer");
      for (const change of [
        { result: { status: "accept", meets: false } },
        { precisionChecks: [] },
        { partialYearRule: { basis: "unspecified" } },
        { recorded: data.recorded.slice(1) },
        { input: null },
      ])
        assert.throws(() => replayReport(text({ ...data, ...change })));
    }
  }
});

function manualSelection() {
  const original = "public/stress/work-02-clean.png";
  const bytes = readFileSync(original);
  const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const reference = "private-file.png · p. 1";
  const row: Observation = {
    id: 1,
    timestamp: time,
    field: "gross",
    source: {
      name: "private-file.png",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      page: 1,
      pageSize: [w, h],
      rotation: 0,
      width: w,
      height: h,
      box: [0, 0, w, h],
    },
    applications: [
      {
        timestamp: time,
        method: "verified",
        label: reference,
        value: "2490141",
        entered: "24,90,141",
        workKey: 1,
        target: "gross",
      },
    ],
  };
  const d = insert(
    openDraft(),
    "gross",
    1,
    { text: "2490141", origin: { kind: "verified", ref: 1 } },
    reference,
  );
  return { row, d, original };
}

test("only the latest applied selection for a given work and target can be current", () => {
  const { row } = manualSelection();
  const original = row.applications![0];
  const replacement: Observation = {
    ...row,
    id: 2,
    field: "millions",
    applications: [{ ...original, entered: "5.00", value: "5000000" }],
  };
  const other: Observation = { ...row, id: 3, applications: [{ ...original, workKey: 2 }] };
  // Equal timestamps are possible. A newer selection for another work must
  // not invalidate the current link, even if that work has since been removed.
  const rows = [row, replacement, other];
  for (const excluded of [false, true]) {
    const d = openDraft("january");
    d.nextWorkKey = 3;
    d.works[0].completion = manual("2022");
    if (excluded) d.works.push({ ...emptyWork(2), count: "no" });
    const linked = (ref: number, value: string) =>
      insert(d, "gross", 1, { text: value, origin: { kind: "verified", ref } }, original.label);
    const current = linked(2, "5000000");
    const accepted = replayReport(text(packet(current, rows, time, references)));
    assert(accepted.result.status === "accept" && accepted.result.meets);
    const stale = packet(linked(1, original.value!), rows, time, references);
    assert(stale.result.status === "accept" && !stale.result.meets);
    assert.throws(() => replayReport(text(stale)), /Invalid desk inputs/);
    const edited = insert(current, "gross", 1, manual("2450000"));
    edited.works[0].reference = "Edited";
    const manualResult = replayReport(text(packet(edited, rows, time, references))).result;
    assert(manualResult.status === "accept" && !manualResult.meets);
  }
});

test("an applied reading supersedes a public work field even if the preset would pass", () => {
  const { row } = manualSelection();
  const applied = row.applications![0];
  const session = readFileSync("evidence/browser/january.json", "utf8");
  const unused = rebuildReport(session, references).rows.map((r) => ({ ...r, applications: [] }));
  for (const excluded of [false, true]) {
    const d = openDraft("january", true);
    if (excluded) d.works.push({ ...emptyWork(d.nextWorkKey++), count: "no" });
    const untouched = replayReport(text(packet(d, unused, time, references)));
    assert.deepEqual(untouched.draft.works, d.works);
    const dated = insert(d, "completion", 1, manual("01-01-2022"));
    const stale = packet(dated, [row], time, references);
    assert.equal(stale.format, excluded ? "clause-six/2" : "clause-six/1");
    assert(stale.result.status === "accept" && stale.result.meets);
    assert.throws(() => replayReport(text(stale)), /Invalid desk inputs/);
    const linked = insert(dated, "gross", 1, {
      text: applied.value!,
      origin: { kind: "verified", ref: row.id },
    });
    const current = replayReport(text(packet(linked, [row], time, references)));
    assert(current.result.status === "accept" && !current.result.meets);
    const year: Observation = {
      ...row,
      field: "year",
      applications: [{ ...applied, target: "completion", value: "2023", entered: "2023" }],
    };
    assert.throws(() => replayReport(text(packet(d, [year], time, references))), /Invalid desk inputs/);
    const revised = insert(d, "completion", 1, manual("2023"));
    assert.equal(replayReport(text(packet(revised, [year], time, references))).sourceChecks.length, 0);
  }
});

test("replay rejects a superseded tender link, including a previous use of the same selection", () => {
  const { row } = manualSelection();
  const a = { ...row.applications![0], target: "one" as const, label: "Tender", workKey: null };
  const b = { ...a, entered: "3900000", value: "3900000" };
  const first: Observation = { ...row, field: "one", applications: [a, b] };
  const second: Observation = { ...first, id: 2, applications: [a] };
  const d = openDraft();
  function check(ref: number, amount: string, rows: Observation[]) {
    const linked = insert(d, "one", 0, { text: amount, origin: { kind: "verified", ref } });
    return replayReport(text(packet(linked, rows, time, references)));
  }
  assert.throws(() => check(1, a.value!, [first]), /Invalid desk inputs/);
  assert.equal(check(1, b.value, [first]).draft.rules.one.text, b.value);
  assert.throws(() => check(1, b.value, [first, second]), /Invalid desk inputs/);
  assert.equal(check(2, a.value!, [first, second]).draft.rules.one.text, a.value);
  // Choosing another tender replaces all of the rules without clearing the log.
  const preset = openDraft("january", true);
  const switched = replayReport(text(packet(preset, [first, second], time, references)));
  assert.deepEqual(switched.draft.rules, preset.rules);
});

test("an incomplete review replays, but broken application history and invalid coordinates fail", () => {
  const { row, d } = manualSelection();
  const report = packet(d, [row], time, references);
  assert.equal(replayReport(text(report)).result.status, "abstain");
  assert.deepEqual(rebuildReport(text(report), references).rows, [row]);
  const [obs] = report.observations;
  for (const change of [
    { workKey: 2 },
    { entered: "24,90,140" },
    { method: "patram" },
    { target: "one" },
  ]) {
    const applications = [{ ...obs.applications[0], ...change }];
    assert.throws(() => replayReport(text({ ...report, observations: [{ ...obs, applications }] })));
  }
  for (const change of [{ rotation: 1e99 }, { box: [2, 2, 1, 1] }, { page: 0 }, { sha256: "0000" }]) {
    const source = { ...obs.source, ...change };
    assert.throws(() => replayReport(text({ ...report, observations: [{ ...obs, source }] })));
  }
  assert.throws(() => replayReport(text(report).replace("{", '{"format":"other",')));
  const [first] = obs.applications;
  for (const workKey of [2, 99]) {
    const applications = [{ ...first, workKey }, first];
    const edited = {
      ...report,
      draft: { ...d, nextWorkKey: 3 },
      observations: [{ ...obs, applications }],
    };
    assert.throws(() => replayReport(text(edited)));
  }
  const deleted = { ...d, nextWorkKey: 3, works: [emptyWork(2)] };
  assert.equal(replayReport(text(packet(deleted, [row], time, references))).observations.length, 1);
  const invalid = { ...d, nextWorkKey: 3 };
  assert.throws(() =>
    replayReport(
      text(
        packet(
          invalid,
          [{ ...row, applications: [{ ...first, workKey: 3 }, first] }],
          time,
          references,
        ),
      ),
    ),
  );
});

test("replay requires a field name before converting a printed million-rupee figure", () => {
  const { row, d } = manualSelection();
  // JS property lookup can coerce a single-element array to a field name.
  // Comparing that array to the string "millions" would skip the conversion.
  const bad = { ...row, field: ["millions"] as unknown as "millions" };
  const item = packet(d, [bad], time, references);
  assert.throws(() => replayReport(text(item)), /Invalid source/);
});

test("replay checks the two archived Chromium readings, reused context and both source labels", () => {
  // Exercise a report with real worker replies on the prepared PDFium PNG.
  // The desk's separate PDF.js check uses a different image hash.
  const [ready, ...reads]: Reply[] = JSON.parse(readFileSync("evidence/browser/selected.json", "utf8"));
  assert(ready.kind === "ready");
  const image = JSON.parse(readFileSync("evaluation/records/inputs.jsonl", "utf8").split("\n")[0]);
  const source: Observation["source"] = {
    name: image.image,
    page: 1,
    pageSize: [275, 210],
    width: 275,
    height: 210,
    box: [0, 0, 275, 210],
    rotation: 0,
    sha256: image.sha256,
  };
  const label = sourceReference(source);
  let draft = openDraft("january");
  const rows: Observation[] = [];
  for (const [i, r] of reads.entries()) {
    assert(r.kind === "result");
    const {
      seconds,
      prefixCached,
      rgbSha256,
      pairs: [pair],
    } = r;
    const target = i ? "completion" : "gross";
    const value = i ? "2022" : "3980000";
    rows.push({
      id: i + 1,
      field: i ? "year" : "millions",
      source,
      timestamp: time,
      applications: [{ timestamp: time, method: "patram", workKey: 1, target, value, label }],
      run: { kernel: ready.kernel, seconds, pair, prefixCached, rgbSha256 },
    });
    draft = insert(draft, target, 1, { text: value, origin: { kind: "patram", ref: i + 1 } }, label);
  }
  const report = packet(draft, rows, time, references);
  const rebuilt = rebuildReport(text(report), references);
  assert.deepEqual(rebuilt.rows, rows);
  assert.deepEqual(rebuilt.report, replayReport(text(report)));
  assert.equal(text(packet(rebuilt.report.draft, rebuilt.rows, time, references)), text(report));
  const { result } = replayReport(text(report));
  assert(result.status === "accept" && result.meets);
  for (const change of [{ kernel: "simd" }, { rgbSha256: "0".repeat(64) }, { seconds: 0 }]) {
    const observations = [report.observations[0], { ...report.observations[1], ...change }];
    assert.throws(() => replayReport(text({ ...report, observations })), /Invalid source/);
  }
  const [work] = draft.works;
  for (const completion of ["another.pdf · p. 2", { rgba: [1] }]) {
    const works = [{ ...work, sourceNames: { ...work.sourceNames, completion } }];
    assert.throws(
      () => replayReport(text({ ...report, draft: { ...draft, works } })),
      /Invalid desk inputs/,
    );
  }
});

test("replay can match the original bytes without disclosing the file name or typed values", () => {
  const { row, d, original } = manualSelection();
  const folder = mkdtempSync(join(tmpdir(), "clause-six-report-"));
  try {
    const filename = join(folder, "secret.json");
    const run = (...paths: string[]) =>
      spawnSync(process.execPath, ["scripts/check-report.ts", filename, ...paths], {
        encoding: "utf8",
      });
    writeFileSync(filename, text(packet(d, [row], time, references)), { mode: 0o600 });
    const ok = run(original);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /1 matched, 0 unchecked/);
    assert.doesNotMatch(ok.stdout + ok.stderr, /private|secret|2490141|work-02/i);
    assert.equal(run("public/stress/work-02-stress.png").status, 1);
    assert.equal(run(original, original).status, 1);
    writeFileSync(filename, '{ "private": "secret" invalid }');
    const invalid = run();
    assert.equal(invalid.status, 1);
    assert.doesNotMatch(invalid.stdout + invalid.stderr, /private|secret/i);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
