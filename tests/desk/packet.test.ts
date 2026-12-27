import test from "node:test";
import assert from "node:assert/strict";
import { insert, openDraft, manual, decide, emptyWork } from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";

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

test("replacing both reported figures retains the comparison warning and removes their citations", () => {
  let d = insert(openDraft("january", true), "gross", 1, manual("1000000"));
  d = insert(d, "completion", 1, manual("2022-12-31"));
  const report = packet(d, [], "2026-01-31T12:00:00.000Z");
  assert.equal(report.draft.works[0].gross.origin?.kind, "manual");
  assert.match(report.publicComparisons[0].note, /Hypothetical changes to Molvan: amount, completion/);
  assert.ok(report.published.molvan);
  assert.equal(report.result.status, "accept");
  assert.equal(report.result.proof[0].valuations[0].document, "Molvan Approach Road");
});

test("a renamed or quarter-turned selection cannot count as the value of two different works", () => {
  let d = openDraft("january");
  d.works = [1, 2].map((key) => ({
    ...emptyWork(key),
    reference: `Contract ${key}`,
    completion: manual("31-01-2023"),
  }));
  const amount = (ref: number) => ({ text: "3000000", origin: { kind: "verified" as const, ref } });
  d = insert(d, "gross", 1, amount(1));
  d = insert(d, "gross", 2, amount(1));
  assert.equal(decide({ ...d, independent: true }).result.status, "abstain");
  d = insert(d, "gross", 2, amount(2));
  d.independent = true;
  const one: Observation = {
    id: 1,
    field: "gross",
    timestamp: "2026-01-31T12:00:00.000Z",
    source: {
      name: "page.png",
      sha256: "c".repeat(64),
      page: 1,
      pageSize: [800, 700],
      rotation: 0,
      box: [10, 20, 210, 120],
      width: 200,
      height: 100,
    },
  };
  const two: Observation = {
    ...one,
    id: 2,
    source: {
      ...one.source,
      name: "other.png",
      pageSize: [700, 800],
      rotation: 90,
      box: [580, 10, 680, 210],
      width: 100,
      height: 200,
    },
  };
  const r = packet(d, [one, two], one.timestamp);
  assert.equal(r.result.status, "abstain");
  assert.match(r.result.reason, /already linked/);
  two.source.page = 2;
  const valid = decide(d, [one, two]);
  assert.equal(valid.result.status, "accept");
  assert.ok(valid.result.meets);
});
