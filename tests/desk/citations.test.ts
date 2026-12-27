import assert from "node:assert/strict";
import test from "node:test";
import { referenceFields, sourceTraces } from "../../scripts/source-traces.ts";
import {
  decide,
  deskValue,
  emptyWork,
  insert,
  manual,
  openDraft,
  type Field,
} from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";
import { confirmSources, sourceChecks } from "../../src/desk/source-checks.ts";
import records from "../../src/records/sources.json" with { type: "json" };
import { type Selection, registeredArea } from "../../src/records/regions.ts";

const time = "2026-01-31T12:00:00Z";
const linked = (text: string) => ({ text, origin: { kind: "verified" as const, ref: 1 } });
function cited(field: Field, citation: Selection): Observation {
  const r = registeredArea(citation);
  return {
    id: 1,
    field,
    timestamp: time,
    source: {
      sha256: records[citation.record].sha256,
      page: r.page,
      rotation: 0,
      pageSize: [1200, 1500],
      box: r.boxes.at(-1) as [number, number, number, number],
      width: r.frame[0],
      height: r.frame[1],
      name: "renamed.pdf",
      citation,
    },
  };
}

test("the checked terms and work fields stay linked only to matching transcriptions", () => {
  for (const { id, field, selection, checked, target } of referenceFields()) {
    const row = cited(field, selection);
    const draft = openDraft(selection.record === "november" ? "november" : "january", true);
    const value = deskValue(field, checked)!;
    const correct = insert(draft, target, 1, linked(value));
    assert.notEqual(decide(correct, [row]).result.status, "abstain", id);
    const mismatch = insert(
      draft,
      target,
      1,
      linked(target === "completion" ? "2021" : target === "deadline" ? "2026-01-01" : "8"),
    );
    const result = decide(mismatch, [row]).result;
    assert.equal(result.status, "abstain", id);
    assert.match(result.reason, /checked/i);
    row.source.sha256 = "0".repeat(64);
    assert.equal(decide(correct, [row]).result.status, "abstain", id);
  }
});

test("dropping January’s zero cannot make three small works pass with a checked citation", () => {
  const d = openDraft("january");
  d.works = [1, 2, 3].map((key) => ({
    ...emptyWork(key),
    reference: `Work ${key}`,
    gross: manual("300000"),
    completion: manual("2022"),
  }));
  d.independent = true;
  const initial = decide(d).result;
  assert(initial.status === "accept" && !initial.meets);
  const row = cited("three", { record: "january", region: 1 });
  const wrong = insert(d, "three", 0, linked("240000"));
  assert.equal(packet(wrong, [row], time).result.status, "abstain");
  const good = insert(wrong, "three", 0, linked("2400000"));
  assert.deepEqual(decide(good, [row]).result, initial);
  const hypothetical = insert(good, "three", 0, manual("240000"));
  const edited = decide(hypothetical, [row]).result;
  assert(edited.status === "accept" && edited.meets);
  assert.equal(hypothetical.notice, "custom");
  assert.deepEqual(hypothetical.rules.three.origin, { kind: "manual" });
});

test("links to a Patram result require a matching accepted reading in the log", () => {
  const row = cited("three", { record: "january", region: 1 });
  const d = insert(openDraft("january", true), "three", 0, {
    text: "2400000",
    origin: { kind: "patram", ref: 1 },
  });
  assert.equal(decide(d, [row]).result.status, "abstain");
  const { reads } = sourceTraces().find((v) => v.id === "january-three")!;
  row.run = {
    pair: reads,
    prefixCached: true,
    kernel: "test",
    seconds: reads[0].seconds + reads[1].seconds,
    rgbSha256: "0".repeat(64),
  };
  assert.equal(decide(d, [row]).result.status, "abstain");
  assert.equal(decide(insert(d, "three", 0, linked("2400000")), [row]).result.status, "accept");
});

test("the two identified notices cannot be reconciled as one, even if renamed", () => {
  const d = insert(openDraft("november", true), "completion", 1, manual("10-12-2022"));
  const initial = decide(d).result;
  assert(initial.status === "accept" && !initial.meets);
  const row = cited("submissionEnd", { record: "january", region: 0 });
  const mixed = insert(d, "deadline", 0, linked("2026-01-31"));
  const [check] = sourceChecks(mixed, [row]);
  assert.match(check.reason, /different tenders/);
  const attempted = confirmSources(mixed, check, true);
  assert.equal(decide(attempted, [row]).result.status, "abstain");
  assert.deepEqual(attempted.confirmedSources, []);
  assert.equal(decide({ ...attempted, confirmedSources: [check.id] }, [row]).result.status, "abstain");
  delete row.source.citation;
  assert.equal(decide(attempted, [row]).result.status, "abstain");
});

test("precision checks preserve the printed amount and flag both sides of the November boundary", () => {
  const d = openDraft("november", true);
  assert.equal(packet(d, [], time).precisionChecks[0].sensitivity, null);
  for (const [date, meets, testRupees] of [
    ["09-12-2022", true, "3975000"],
    ["10-12-2022", false, "3985000"],
  ] as const) {
    const candidate = insert(d, "completion", 1, manual(date));
    const result = packet({ ...candidate, convention: "prorated" }, [], time);
    assert(result.result.status === "accept" && result.result.meets === meets);
    assert.deepEqual(result.input?.projects[0].certifiedGrossRupees, ["3980000"]);
    assert.deepEqual(result.precisionChecks[0].sensitivity, {
      testRupees,
      status: "accept",
      meets: !meets,
      canChange: true,
    });
    const explicit = insert(candidate, "gross", 1, manual("3980000"));
    assert.deepEqual(packet(explicit, [], time).precisionChecks, []);
  }
  const uncertain = insert(d, "completion", 1, manual("10-12-2022"));
  assert.deepEqual(packet(uncertain, [], time).precisionChecks[0].sensitivity, {
    testRupees: "3985000",
    status: "review",
    meets: null,
    canChange: true,
  });
  const row = cited("millions", { record: "molvan", region: 0 });
  const live = insert(openDraft("january", true), "gross", 1, linked("3980000"));
  const [check] = packet(live, [row], time).precisionChecks;
  assert.equal(check.printedMillions, "3.98");
  assert.equal(check.sensitivity?.canChange, false);
});
