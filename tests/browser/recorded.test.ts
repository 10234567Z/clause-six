import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Reply } from "../../reader/browser/messages.ts";
import { revision, totalBytes } from "../../reader/browser/weights.ts";
import { browserReports } from "../../scripts/browser-reports.ts";
import { replayReport } from "../../scripts/check-report.ts";
import { sha } from "../../scripts/infer.ts";
import { sourceTraces } from "../../scripts/source-traces.ts";
import { assess } from "../../src/reading/protocol.ts";
import records from "../../src/records/sources.json" with { type: "json" };

function archive(name: string) {
  const bytes = readFileSync(`evidence/browser/${name}`);
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").trimEnd().split("\n");
  assert.deepEqual(
    manifest.filter((line) => line.endsWith(`  browser/${name}`)),
    [`${sha(bytes)}  browser/${name}`],
  );
  return bytes.toString();
}

test("the three saved renderer checks distinguish file matches from RGB matches", () => {
  const rows = archive("renderers.jsonl")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  const [november, january] = browserReports();
  assert.deepEqual(
    rows.map((r) => [r.engine, r.version, r.matches]),
    [
      ["chromium", "161.0.8219.4", true],
      ["firefox", "162.0.1", false],
      ["webkit", "27.2", false],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.november)).size, 3);
  for (const row of rows) {
    assert.equal(row.pdfSha256, records.molvan.sha256);
    assert.match(row.november, /^[a-f0-9]{64}$/);
    assert.equal(row.november, row.january);
    assert.equal(row.matches, row.november === november.rgbSha256);
    assert.equal(row.matches, row.january === january.rgbSha256);
  }
});

function checkReplies(raw: string) {
  const [ready, ...results]: Reply[] = JSON.parse(raw);
  assert.deepEqual(ready, { kind: "ready", kernel: "fused" });
  const fields = sourceTraces().filter((r) => r.selection.record === "molvan");
  assert.deepEqual(
    fields.map((f) => f.id),
    ["molvan-value", "molvan-completion"],
  );
  assert.equal(results.length, fields.length);
  return results.map((row, i) => {
    assert(row.kind === "result");
    assert.equal(row.prefixCached, i === 1);
    assert.equal(row.rgbSha256, "a89cd376a0c20cbaddfed2b8b2e7097299869009684ba2a94ac5267eda401b35");
    assert.equal(row.pairs.length, 1);
    const [pair] = row.pairs;
    const field = fields[i];
    assert.deepEqual(
      pair.map((r) => r.text),
      field.reads.map((r) => r.text),
    );
    const reading = assess(field.task, pair);
    assert.equal(reading.status, "accept");
    assert.equal(reading.answer, field.checked);
    assert(row.seconds >= pair[0].seconds + pair[1].seconds);
    for (const r of pair) {
      assert(r.seconds > 0 && r.tokens > 0 && !r.truncated);
      assert(r.margins && r.margins.length === r.tokens);
      assert.equal(r.margin, Math.min(...r.margins));
      assert(r.margins.every((m) => Number.isFinite(m) && m >= 0));
    }
    return {
      seconds: row.seconds,
      answers: pair.map(({ seconds: _, ...answer }) => answer),
    };
  });
}

test("the Chromium worker trace matches the supplied PNG and checked filing fields", () => {
  const log = archive("selected.txt");
  const array = archive("selected.json");
  assert(log.includes(`verify 0 ${totalBytes} ${totalBytes} 34s\nvision 0 1 25 36s\n`));
  assert.equal(log.slice(log.indexOf("\n[\n") + 1, log.indexOf("\n]\n") + 3), array);
  const fields = checkReplies(array);
  assert.equal(fields.reduce((total, field) => total + field.seconds, 0).toFixed(3), "1035.213");
});

test("a full OPFS download gives the same tokens and gaps, reopens and clears offline", () => {
  const log = archive("download.txt");
  const start = log.indexOf("\n[\n");
  const end = log.indexOf("\n]\n", start);
  assert(start > 0 && end > start);
  const progress = log.slice(0, start).split("\n");
  assert.equal(progress[0], "Chromium disk cache · 161.0.8219.4");
  const get = progress.indexOf(`download 0 ${totalBytes} ${totalBytes} 518s`);
  const verify = progress.indexOf(`verify 0 ${totalBytes} ${totalBytes} 526s`);
  assert(get > 0 && verify > get && progress[verify + 1].startsWith("vision "));
  const fields = checkReplies(log.slice(start + 1, end + 2));
  assert.equal(fields.reduce((total, field) => total + field.seconds, 0).toFixed(3), "479.888");
  assert.deepEqual(
    fields.map((field) => field.answers),
    checkReplies(archive("selected.json")).map((field) => field.answers),
  );
  assert(log.endsWith(`Reopened and verified ${totalBytes} bytes offline; removed browser cache.\n`));
});

test("the exported PDF.js desk linked two Patram readings to both checked notices", () => {
  const runs = browserReports();
  assert.deepEqual(JSON.parse(archive("desk.json")), {
    browser: "161.0.8219.4",
    model: revision,
    reports: Object.fromEntries(runs.map(({ notice, text }) => [notice, sha(text)])),
  });
  assert.deepEqual(
    runs.map((r) => r.notice),
    ["november", "january"],
  );
  const [november, january] = runs.map(({ notice, text, seconds, rgbSha256 }) => {
    assert.equal(text, archive(`${notice}.json`));
    assert.equal(seconds.toFixed(3), "1410.167");
    const report = replayReport(text);
    assert.equal(report.draft.convention, "both");
    assert.equal(report.recorded.length, 8);
    assert.equal(report.observations.length, 2);
    assert(report.observations.every((r) => "rgbSha256" in r && r.rgbSha256 === rgbSha256));
    assert.equal(report.draft.works.length, 1);
    assert(report.result.status !== "abstain");
    assert.equal(report.result.interpretations, 730);
    return report;
  });
  assert.equal(november.result.status, "review");
  assert.equal(november.result.check.field, "completionDates");
  assert.equal(january.result.status, "accept");
  assert(january.result.meets);
  assert.deepEqual(november.observations, january.observations);
  assert.deepEqual(november.draft.works, january.draft.works);
  assert.notEqual(november.published.november.sha256, january.published.january.sha256);
  for (const [i, row] of november.observations.entries()) {
    assert("pair" in row);
    assert.equal(row.field, i ? "year" : "millions");
    assert.equal(row.kernel, "fused");
    assert.equal(row.source.citation?.renderer, "PDF.js");
    assert.equal(row.source.citation?.record, "molvan");
    assert.equal(row.source.page, 238);
    assert.equal(row.rgbSha256, "274d8a5d3a333702c4eea85bca2ce55aa4db63bbcda43069a0e6084f1439406e");
    assert.equal(row.prefixCached, !!i);
    assert.equal(row.seconds.toFixed(3), i ? "429.916" : "980.251");
    assert.deepEqual(
      row.pair.map((r) => r.text),
      i ? ["2022", "2022"] : ["3.98", "3.98"],
    );
    assert.deepEqual(
      row.pair.map((r) => r.margin?.toFixed(3)),
      i ? ["6.443", "6.014"] : ["8.448", "6.777"],
    );
    assert.equal(row.assessment.status, "accept");
    assert(row.proposal.canUse && row.proposal.matches);
    const target = i ? "completion" : "gross";
    const work = november.draft.works[0];
    assert.deepEqual(work[target], {
      text: i ? "2022" : "3980000",
      origin: { kind: "patram", ref: row.id },
    });
    assert.deepEqual(
      row.applications.map((a) => [a.method, a.target, a.workKey]),
      [["patram", target, work.key]],
    );
  }
});
