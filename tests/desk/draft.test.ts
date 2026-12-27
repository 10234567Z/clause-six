import test from "node:test";
import assert from "node:assert/strict";
import {
  decide,
  openDraft,
  insert,
  manual,
  deskValue,
  emptyWork,
  omitOption,
  type Draft,
} from "../../src/desk/draft.ts";

test("a blank desk does not assert any tender, reported value, date or result", () => {
  const draft = openDraft();
  assert.ok(Object.values(draft.rules).every((v) => !v.text && !v.origin));
  assert.equal(draft.works[0].reference, "");
  assert.equal(decide(draft).result.status, "abstain");
  for (const key of ["deadline", "rate", "years", "one"] as const) {
    const d = openDraft("november", true);
    const invalid = insert(d, key, 1, manual("not visible"));
    assert.equal(invalid.notice, "custom");
    assert.equal(decide(invalid).result.status, "abstain");
  }
});
test("blank options cannot silently remove an alternative or turn a pass into a failure", () => {
  const complete = insert(openDraft("november", true), "completion", 1, manual("01-01-2022"));
  const first = decide(complete).result;
  assert(first.status === "accept" && first.meets);
  assert.throws(() => omitOption(complete, "one", true));
  const missing = insert(complete, "one", 0, manual(""));
  const r = decide(missing).result;
  assert.equal(r.status, "abstain");
  assert.match(r.reason, /1-work minimum/);
  const absent = omitOption(missing, "one", true);
  const second = decide(absent).result;
  assert(second.status === "accept" && !second.meets);
  assert.equal(decide(omitOption(absent, "one", false)).result.status, "abstain");
  const restored = insert(absent, "one", 0, manual("4800000"));
  assert.deepEqual(restored.omitted, []);
  assert.deepEqual(decide(restored).result, first);
});
test("the source presets and a corrected day use the decision engine", () => {
  const a = openDraft("november", true),
    b = openDraft("january", true);
  assert.equal(decide(a).result.status, "review");
  assert.equal(decide(b).result.status, "accept");
  assert.equal(a.works[0].gross.origin?.kind, "published");
  const d = insert(a, "completion", 1, manual("10-12-2022"));
  const answer = decide(d);
  assert.equal(answer.result.status, "accept");
  assert.equal(answer.result.meets, false);
  assert.equal(d.works[0].completion.origin?.kind, "manual");
  assert.equal(d.works[0].gross.origin?.kind, "published");
});
test("no accepted guess is substituted for an open field; whole units only", () => {
  assert.equal(deskValue("millions", "3.98"), "3980000");
  assert.equal(deskValue("millions", "0.000001"), "1");
  assert.equal(deskValue("millions", "0"), null);
  assert.equal(deskValue("millions", "3.1234567"), null);
  assert.equal(deskValue("gross", "3.98"), null);
  let d = insert(openDraft("january"), "completion", 1, manual("24/12/2022"), "Certificate A");
  d = insert(d, "gross", 1, { text: "", origin: { kind: "open", ref: 1 } });
  assert.equal(decide(d).result.status, "abstain");
  const a = decide(d, [
    {
      id: 1,
      field: "gross",
      timestamp: "2026-01-31T12:00:00Z",
      source: {
        name: "A.pdf",
        sha256: "1".repeat(64),
        page: 1,
        rotation: 0,
        width: 160,
        height: 80,
        pageSize: [800, 1100],
        box: [0, 0, 160, 80],
      },
    },
  ]);
  assert.equal(a.input?.projects[0].certifiedGrossRupees, "unreadable");
  assert.equal(a.result.status, "review");
  d = insert(d, "gross", 1, manual("39,80,000"));
  assert.equal(d.works[0].open, false);
  assert.equal(decide(d).result.status, "accept");
});
test("ambiguity stays open until independent readings have been confirmed", () => {
  const d = insert(openDraft("november", true), "completion", 1, manual("19/11/2022;10/12/2022"));
  assert.equal(decide(d).result.status, "abstain");
  assert.equal(decide({ ...d, independent: true }).result.status, "review");
  const extra = {
    ...emptyWork(2),
    reference: "Work B",
    gross: manual("55,00,000"),
    completion: manual("2022-05-07"),
  };
  const e: Draft = { ...d, works: [...d.works, extra] };
  assert.equal(decide(e).result.status, "abstain");
  const answer = decide({ ...e, independent: true });
  assert.equal(answer.result.status, "accept");
  assert.equal(answer.result.meets, true);
  const duplicate = { ...extra, reference: d.works[0].reference };
  assert.equal(
    decide({ ...e, independent: true, works: [d.works[0], duplicate] }).result.status,
    "abstain",
  );
});
