import test from "node:test";
import assert from "node:assert/strict";
import { insert, openDraft, manual, decide, emptyWork, reviseWork } from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";
import sources from "../../src/records/sources.json" with { type: "json" };

test("the filing preset cannot be counted again through its PDF shortcut", () => {
  let d = insert(openDraft("november", true), "completion", 1, manual("10-12-2022"));
  const first = decide(d).result;
  assert(first.status === "accept" && !first.meets);
  const r = sources.molvan.regions[0];
  const log: Observation[] = [
    {
      id: 1,
      field: "millions",
      timestamp: "2026-01-31T12:00:00Z",
      source: {
        citation: { record: "molvan", region: 0 },
        name: "renamed.pdf",
        sha256: sources.molvan.sha256,
        page: r.page,
        pageSize: [1348, 953],
        rotation: 0,
        box: r.boxes[1] as [number, number, number, number],
        width: r.frame[0],
        height: r.frame[1],
      },
    },
  ];
  d.works.push({ ...emptyWork(2), completion: manual("2022") });
  d = insert(d, "gross", 2, { text: "3980000", origin: { kind: "verified", ref: 1 } }, "Filing row 4");
  const res = decide({ ...d, independent: true }, log).result;
  assert.equal(res.status, "abstain");
  assert.match(res.reason, /already linked/);
  const relinked = insert(openDraft("november", true), "gross", 1, d.works[1].gross);
  assert.equal(decide(relinked, log).result.status, "review");

  const source = log[0].source;
  delete source.citation;
  source.pageSize = [2526, 1786]; // Same PDF at 3 px/pt in the manual picker.
  for (const box of [
    [1292, 844, 1774, 968],
    [1381, 849, 1463, 901], // only the printed number
    [1030, 777, 1481, 920], // wider selection including a row label
  ] as const) {
    source.box = [...box];
    source.width = box[2] - box[0];
    source.height = box[3] - box[1];
    const duplicate = decide({ ...d, independent: true }, log).result;
    assert.equal(duplicate.status, "abstain");
    assert.match(duplicate.reason, /already linked/);
  }
  source.box = [1389, 977, 1464, 1014]; // a separate row
  assert.notEqual(decide({ ...d, independent: true }, log).result.status, "abstain");
});

test("source-derived labels follow replacements; named projects keep their own name", () => {
  const link = (ref: number) => ({ text: "5000000", origin: { kind: "verified" as const, ref } });
  let d = insert(openDraft("january"), "completion", 1, manual("2022"), "C.pdf · p. 5");
  d = insert(d, "gross", 1, link(1), "A.pdf · p. 1");
  assert.equal(decide(d).input?.projects[0].document, "A.pdf · p. 1");
  d = insert(d, "gross", 1, link(2), "B.pdf · p. 2");
  const r = decide(d);
  assert.equal(r.input?.projects[0].document, "B.pdf · p. 2");
  assert.equal(r.result.status, "accept");
  assert.equal(r.result.proof[0].valuations[0].document, "B.pdf · p. 2");
  assert.equal(reviseWork(d.works[0], { gross: manual("6000000") }).reference, "C.pdf · p. 5");
  d.works[0] = reviseWork(d.works[0], { reference: "Contract 4" });
  d = insert(d, "gross", 1, link(3), "D.pdf · p. 3");
  assert.equal(d.works[0].reference, "Contract 4");
});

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
