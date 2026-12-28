import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sources from "../../src/records/sources.json" with { type: "json" };
import { fieldsFor, identify, recordIds, registeredArea } from "../../src/records/regions.ts";
import { questions } from "../../src/desk/draft.ts";
import { referenceFields, sourceTraces } from "../../scripts/source-traces.ts";
import { openDraft } from "../../src/desk/draft.ts";
import { packet } from "../../src/desk/evidence.ts";

test("the public trace keeps the lost zero and stays distinct from both current inputs and live reads", () => {
  const rows = sourceTraces();
  assert.equal(rows.filter((r) => r.matches).length, 8);
  assert.equal(rows.filter((r) => r.assessment.reason === "weak").length, 5);
  assert.deepEqual(
    rows.filter((r) => r.assessment.reason === "disagree").map((r) => r.id),
    ["january-three"],
  );
  const t = "2026-01-31T12:00:00.000Z";
  const linked = packet(openDraft("january", true), [], t, rows);
  assert.equal(linked.recorded.length, 8);
  assert.equal(linked.observations.length, 0);
  assert.equal(linked.fieldSources["Work 1"].completionYearOnly, "2022");
  assert.equal(linked.draft.rules.three.text, "2400000");
  const threshold = linked.recorded.find((r) => r.id === "january-three")!;
  assert.equal("line" in threshold, false, "GitHub anchors must not change saved report bytes");
  assert.equal(threshold.assessment.answer, null);
  assert.deepEqual(
    threshold.reads.map((r) => r.text),
    ["240000", "24,00,000/-"],
  );
  assert.equal(packet(openDraft(), [], t, rows).recorded.length, 0);
});

test("each recorded field links to the exact archived pair of first responses", () => {
  const raw = readFileSync("evidence/records/predictions.jsonl", "utf8").split("\n");
  for (const { line, id, reads } of sourceTraces()) {
    const row = JSON.parse(raw[line - 1]);
    assert.equal(row.id, id);
    assert.deepEqual(row.reads, reads);
  }
});

test("the checked fields match the frozen prompt and crop register", () => {
  const refs = referenceFields();
  assert.deepEqual(
    refs.map((f) => f.checked),
    [
      "3.98",
      "2022",
      "2025-11-19",
      "4800000",
      "3600000",
      "2400000",
      "7",
      "7",
      "2026-01-31",
      "4800000",
      "3600000",
      "2400000",
      "7",
      "7",
    ],
  );
});

test("only exact issuer fingerprints enable the seven cited areas and all fourteen questions", () => {
  const fields: string[] = [];
  let crops = 0;
  for (const record of recordIds) {
    const entry = sources[record];
    assert.equal(identify(entry.sha256), record);
    assert.equal(identify(entry.sha256.slice(1)), undefined);
    for (let region = 0; region < entry.regions.length; region++) {
      const selection = { record, region };
      const r = registeredArea(selection);
      const [w, h] = r.frame;
      assert(r.boxes.every(([x, y, u, v]) => x >= 0 && y >= 0 && u > x && v > y && u - x <= w));
      assert(r.boxes.reduce((n, [, y, , v]) => n + v - y, 0) <= h);
      for (const [i, field] of fieldsFor(selection).entries()) {
        const [key, task, q] = r.questions[i];
        const spec = questions[field];
        assert.equal(spec.target, key === "value" ? "gross" : key);
        assert.equal(spec.task, task);
        assert.equal(spec.question, q);
        fields.push(`${record}-${key}`);
      }
      crops++;
    }
  }
  assert.equal(crops, 7);
  assert.equal(fields.length, 14);
  assert.equal(new Set(fields).size, fields.length);
});
