import assert from "node:assert/strict";
import test from "node:test";
import { referenceFields, sourceTraces } from "../../scripts/source-traces.ts";
import {
  decide,
  deskValue,
  emptyWork,
  handFields,
  insert,
  manual,
  openDraft,
  reviseWork,
  type Field,
} from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";
import { customMillions } from "../../src/desk/precision.ts";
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
      pageSize: r.pageSize as [number, number],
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

test("rechecking both Molvan figures retains the issuer URL, references and comparison", () => {
  const rows = sourceTraces();
  const selection = { record: "molvan", region: 0 } as const;
  const amount = cited("millions", selection);
  const year = { ...cited("year", selection), id: 2 };
  const log = [amount, year];
  const linkYear = { text: "2022", origin: { kind: "verified" as const, ref: 2 } };
  for (const preset of [false, true]) {
    const draft = openDraft("january", preset);
    const current = insert(draft, "gross", 1, linked("3980000"), "renamed.pdf · p. 238");
    const both = insert(current, "completion", 1, linkYear, "renamed.pdf · p. 238");
    const saved = packet(both, log, time, rows);
    assert(saved.result.status === "accept" && saved.result.meets);
    assert.equal(saved.published.molvan.url, records.molvan.url);
    assert.equal(saved.recorded.length, 8);
    assert.equal(saved.observations.length, 2);
    assert.equal(saved.precisionChecks.length, 1);
    assert.deepEqual(
      saved.publicComparisons,
      packet(openDraft("january", true), [], time, rows).publicComparisons,
    );
    const changed = insert(both, "gross", 1, manual("4900000"));
    assert.match(packet(changed, log, time).publicComparisons[0].note, /changes to Molvan: amount\./);
    if (preset) {
      const unlinked = insert(both, "completion", 1, manual("2022"));
      assert.match(
        packet(unlinked, log, time).publicComparisons[0].note,
        /changes to Molvan: completion\./,
      );
    }
  }
  // A fresh check from the same pixels may also use a hand-drawn rectangle.
  delete amount.source.citation;
  const amountOnly = insert(openDraft("november", true), "gross", 1, linked("3980000"));
  assert.doesNotMatch(packet(amountOnly, log, time).publicComparisons[0].note, /Hypothetical/);
  amount.source.page = 239;
  assert.match(packet(amountOnly, log, time).publicComparisons[0].note, /changes to Molvan: amount\./);
  const otherRow = insert(openDraft(), "gross", 1, linked("3980000"));
  const other = packet(otherRow, log, time, rows);
  assert.equal(other.published.molvan.sha256, records.molvan.sha256);
  assert.deepEqual(other.recorded, []);
  assert.deepEqual(other.publicComparisons, []);
  assert.deepEqual(other.precisionChecks, []);
  assert.deepEqual(packet(openDraft(), log, time, rows).published, {});
});

test("only current custom million-rupee links carry the general rounding warning", () => {
  const row = cited("millions", { record: "molvan", region: 0 });
  const d = insert(openDraft("january", true), "gross", 1, linked("3980000"));
  assert.deepEqual(customMillions(d, [row]), []);
  delete row.source.citation;
  row.source.page = 239;
  for (const kind of ["verified", "patram"] as const) {
    const active = insert(d, "gross", 1, { text: "3980000", origin: { kind, ref: 1 } });
    const expected = [{ work: "Work 1", usedRupees: "3980000" }];
    assert.deepEqual(customMillions(active, [row]), expected);
    assert.deepEqual(customMillions(active, [{ ...row, field: "gross" }]), []);
    assert.deepEqual(customMillions(insert(active, "gross", 1, manual("3980000")), [row]), []);
    active.works[0].count = "unclear";
    assert.deepEqual(customMillions(active, [row]), expected);
    active.works[0].count = "no";
    assert.deepEqual(customMillions(active, [row]), []);
  }
  const open = insert(d, "gross", 1, { text: "", origin: { kind: "open", ref: 1 } });
  assert.deepEqual(customMillions(open, [row]), []);
});

test("a fresh review keeps the checked row's history on the correct work after links are replaced", () => {
  const row = cited("millions", { record: "molvan", region: 0 });
  row.applications = [
    {
      timestamp: time,
      label: "Filing",
      target: "gross",
      workKey: 2,
      method: "verified",
      entered: "3.98",
      value: "3980000",
    },
  ];
  const draft = openDraft("january");
  draft.works.push({ ...emptyWork(2), reference: "Replaced work", gross: manual("4900000") });
  const saved = packet(draft, [row], time, sourceTraces());
  assert.equal(saved.publicComparisons.length, 1);
  assert.equal(saved.publicComparisons[0].work, "Work 2");
  assert.match(saved.publicComparisons[0].note, /Previously linked/);
  assert.equal(saved.observations[0].source.issuer?.url, records.molvan.url);
  assert(!saved.published.molvan);
  assert(!saved.recorded.some((r) => r.selection.record === "molvan"));
  draft.works.shift();
  const renumbered = packet(draft, [row], time);
  assert.equal(renumbered.publicComparisons[0].work, "Work 1");
  assert.equal(renumbered.publicComparisons[0].workKey, 2);
});

test("a pair that passes the model gate can still be blocked by the source after leaving the selection", () => {
  const evidence = sourceTraces();
  for (const [id, value, checked, matches] of [
    ["january-three", "240000", "2400000", false],
    ["molvan-value", "3980000", "3980000", true],
  ] as const) {
    const item = evidence.find((r) => r.id === id)!;
    const row = cited(item.field, item.selection);
    // Fault injection only: repeat the missing-zero answer with a large gap.
    const repeat = { ...item.reads[0], margin: 4 };
    row.run = {
      pair: matches ? item.reads : [repeat, repeat],
      kernel: "test",
      seconds: 1,
      prefixCached: false,
      rgbSha256: "0".repeat(64),
    };
    const report = packet(openDraft(), [row], time, evidence);
    assert.deepEqual(report.published, {});
    assert.deepEqual(report.recorded, []);
    const observation = report.observations[0];
    assert("proposal" in observation);
    assert.equal(observation.assessment.status, "accept");
    assert.equal(observation.source.issuer?.url, records[item.selection.record].url);
    assert.deepEqual(observation.proposal, {
      target: item.target,
      checked,
      value,
      matches,
      canUse: matches,
      reason: matches ? "usable" : "reference-conflict",
    });
    assert.deepEqual(observation.applications, []);
  }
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

test("known tenders cannot supply work evidence and the prospectus cannot supply terms", () => {
  const d = openDraft("january", true);
  for (const record of ["november", "january"] as const) {
    for (const [field, target, text] of [
      ["gross", "gross", "6000000"],
      ["completion", "completion", "2026-01-12"],
    ] as const) {
      const row = cited(field, { record, region: 1 });
      delete row.source.citation;
      row.source.page = 1;
      const candidate = insert(d, target, 1, linked(text));
      const [check] = sourceChecks(candidate, [row]);
      const result = decide(check ? confirmSources(candidate, check, true) : candidate, [row]).result;
      assert.equal(result.status, "abstain");
      assert.match(result.reason, /selection/i);
    }
  }
  const row = cited("one", { record: "molvan", region: 0 });
  delete row.source.citation;
  const candidate = insert(d, "one", 1, linked("4800000"));
  const [check] = sourceChecks(candidate, [row]);
  assert.equal(decide(confirmSources(candidate, check, true), [row]).result.status, "abstain");
});

test("a notice hash alone cannot attach an unrelated page or clause to a term", () => {
  for (const record of ["january", "november"] as const) {
    const d = insert(openDraft(record, true), "one", 0, linked("4800000"));
    const row = cited("one", { record, region: 0 });
    delete row.source.citation;
    assert.deepEqual(handFields(row.source), ["deadline"]);
    assert.equal(decide(d, [row]).result.status, "abstain");
    row.source.page = 1;
    assert.deepEqual(handFields(row.source), []);
    row.source.page = 3;
    row.source.box = [410, 1050, 490, 1120];
    assert.deepEqual(handFields(row.source), ["rate"]);
    assert.equal(decide(d, [row]).result.status, "abstain");
    row.source.box = [733, 796, 808, 820]; // clipped last digit
    assert.deepEqual(handFields(row.source), []);
    row.source.box = [730, 796, 830, 820];
    assert.deepEqual(handFields(row.source), ["one"]);
    assert.notEqual(decide(d, [row]).result.status, "abstain");
    row.source.pageSize = [1348, 953];
    row.source.rotation = 90;
    row.source.box = [528, 730, 552, 830];
    assert.deepEqual(handFields(row.source), ["one"]);
    row.source.box = [395, 112, 703, 885];
    assert.deepEqual(handFields(row.source), ["one", "two", "three", "years"]);
  }
});

test("a cut through Molvan’s printed amount or year cannot fall back to an unchecked link", () => {
  let d = insert(openDraft("november", true), "completion", 1, manual("10-12-2022"));
  d.works.push({ ...emptyWork(2), completion: manual("10-12-2022") });
  d = insert(d, "gross", 2, linked("3980000"), "Separate reference");
  const row = cited("millions", { record: "molvan", region: 0 });
  delete row.source.citation;
  for (const box of [
    [1380, 864, 1460, 910], // Cuts the top of the amount at the manual render scale.
    [1400, 867, 1404, 872], // Entirely inside the printed figure.
    [1600, 844, 1660, 910], // Cuts through 2022.
  ] as const) {
    row.source.pageSize = [2526, 1787];
    row.source.box = [...box];
    for (let i = 0; i < 4; i++) {
      row.source.rotation = i * 90;
      const [width, height] = row.source.pageSize;
      const [l, t, r, b] = row.source.box;
      row.source.width = r - l;
      row.source.height = b - t;
      assert.deepEqual(handFields(row.source), []);
      const report = packet({ ...d, independent: true }, [row], time);
      assert.equal(report.result.status, "abstain");
      assert.equal(report.input, null);
      row.source.pageSize = [height, width];
      row.source.box = [height - b, l, height - t, r];
    }
  }
});

test("hand-selected Molvan digits keep their units, reference and print precision", () => {
  const d = insert(openDraft("november", true), "completion", 1, manual("10-12-2022"));
  const row = cited("millions", { record: "molvan", region: 0 });
  delete row.source.citation;
  row.source.pageSize = [1348, 953];
  row.source.box = [710, 450, 800, 495];
  for (let rotation = 0; rotation < 360; rotation += 90) {
    row.source.rotation = rotation;
    const wrong = insert(d, "gross", 1, linked("39800000"));
    const right = insert(d, "gross", 1, linked("3980000"));
    assert.equal(decide(wrong, [row]).result.status, "abstain");
    const report = packet(right, [row], time);
    assert(report.result.status === "accept" && !report.result.meets);
    assert.equal(report.precisionChecks[0].sensitivity?.canChange, true);
    assert.equal(decide(right, [{ ...row, field: "gross" }]).result.status, "abstain");
    const [width, height] = row.source.pageSize;
    const [l, t, r, b] = row.source.box;
    row.source.pageSize = [height, width];
    row.source.box = [height - b, l, height - t, r];
  }
  row.source.rotation = 0;
  row.source.box = [829, 450, 920, 495];
  row.field = "year";
  assert.equal(decide(insert(d, "completion", 1, linked("2021")), [row]).result.status, "abstain");
  assert.equal(decide(insert(d, "completion", 1, linked("2022")), [row]).result.status, "review");
  row.field = "completion";
  assert.equal(
    decide(insert(d, "completion", 1, linked("2022-12-01")), [row]).result.status,
    "abstain",
  );
});

test("a replaced and renamed comparison keeps its history without claiming the original selection", () => {
  let d = insert(openDraft("january", true), "gross", 1, manual("1000000"));
  d = insert(d, "completion", 1, manual("2024"));
  d.works[0] = reviseWork(d.works[0], { reference: "Another work" });
  d.works.push({ ...emptyWork(2), completion: manual("2022") });
  const row = cited("millions", { record: "molvan", region: 0 });
  d = insert(d, "gross", 2, linked("3980000"), "Molvan");
  const result = packet({ ...d, independent: true }, [row], time);
  assert.equal(result.publicComparisons[0].basis, "molvan");
  assert(result.result.status === "accept" && result.result.meets);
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
