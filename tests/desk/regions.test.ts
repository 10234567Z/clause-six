import test from "node:test";
import assert from "node:assert/strict";
import sources from "../../src/records/sources.json" with { type: "json" };
import { fieldsFor, identify, recordIds, registeredArea } from "../../src/records/regions.ts";
import { questions } from "../../src/desk/draft.ts";
import { referenceFields } from "../../scripts/source-traces.ts";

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
