import test from "node:test";
import assert from "node:assert/strict";
import {
  decide,
  openDraft,
  insert,
  manual,
  deskValue,
  emptyWork,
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
  const a = decide(d);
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
