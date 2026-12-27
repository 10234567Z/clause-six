import test from "node:test";
import assert from "node:assert/strict";
import { insert, openDraft } from "../../src/desk/draft.ts";
import { packet } from "../../src/desk/evidence.ts";

test("the portable evidence record omits image data and carries its field and source link", () => {
  const time = "2026-01-31T12:00:00.000Z";
  const file = {
    name: "local.png",
    width: 23,
    height: 42,
    rotation: 90,
    page: 2,
    sha256: "a".repeat(64),
    pageSize: [300, 400] as [number, number],
    box: [7, 5, 30, 47] as [number, number, number, number],
    rgba: new Uint8ClampedArray([27, 59, 6, 255]),
  };
  const d = insert(openDraft("november", true), "gross", 1, {
    text: "4000000",
    origin: { kind: "verified", ref: 1 },
  });
  const report = packet(d, [{ id: 1, field: "gross", timestamp: time, source: file }], time);
  assert.ok(!JSON.stringify(report).includes("rgba"));
  assert.equal(report.observations[0].source.sha256, file.sha256);
  assert.equal(report.observations[0].source.rotation, 90);
  assert.equal(report.draft.works[0].gross.origin?.kind, "verified");
  assert.equal(report.published.november.regions[0].page, 2);
  assert.deepEqual(report.input?.projects[0].certifiedGrossRupees, ["4000000"]);
  assert.ok(!report.published.january);
});
