import test from "node:test";
import assert from "node:assert/strict";
import { insert, openDraft, manual, decide, emptyWork, reviseWork } from "../../src/desk/draft.ts";
import { packet, type Observation } from "../../src/desk/evidence.ts";
import { confirmSources, reconcile, sourceChecks } from "../../src/desk/source-checks.ts";
import sources from "../../src/records/sources.json" with { type: "json" };

test("a new link on an excluded work keeps the confirmation for active readings", () => {
  const d = openDraft("january", true);
  d.works[0].count = "unclear";
  d.works.push({ ...emptyWork(d.nextWorkKey++), count: "no" });
  d.independent = true;
  const log: Observation[] = [
    {
      id: 1,
      field: "gross",
      timestamp: "2026-12-28T01:30:00.000Z",
      source: {
        name: "test.png",
        sha256: "1".repeat(64),
        page: 1,
        pageSize: [100, 60],
        rotation: 0,
        box: [0, 0, 100, 60],
        width: 100,
        height: 60,
      },
    },
  ];
  const link = { text: "5000000", origin: { kind: "verified" as const, ref: 1 } };
  const before = decide(d, log);
  assert.equal(before.result.status, "review");
  const linked = insert(d, "gross", 2, link, "test.png · p. 1");
  assert.equal(linked.independent, true);
  assert.deepEqual(decide(linked, log), before);
  assert.equal(insert(linked, "gross", 1, link).independent, false);
});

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
  const log: Observation[] = [1, 2].map((id) => ({
    id,
    field: "gross",
    timestamp: "2026-01-31T12:00:00Z",
    source: {
      name: id === 1 ? "A.pdf" : "B.pdf",
      page: id,
      sha256: String(id).repeat(64),
      pageSize: [640, 800],
      rotation: 0,
      width: 150,
      height: 40,
      box: [30, 40, 180, 80],
    },
  }));
  let d = insert(openDraft("january"), "completion", 1, manual("2022"), "C.pdf · p. 5");
  d = insert(d, "gross", 1, link(1), "A.pdf · p. 1");
  assert.equal(decide(d).result.status, "abstain");
  assert.equal(decide(d, [log[0], log[0]]).result.status, "abstain");
  assert.equal(decide(d, log).input?.projects[0].document, "A.pdf · p. 1");
  d = insert(d, "gross", 1, link(2), "B.pdf · p. 2");
  const r = decide(d, log);
  assert.equal(r.input?.projects[0].document, "B.pdf · p. 2");
  assert.equal(packet(d, log, log[0].timestamp).fieldSources["Work 1"].completionYearOnly, "2022");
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
  const log: Observation[] = [{ id: 1, field: "gross", timestamp: time, source: file }];
  const pending = packet(d, log, time);
  assert.equal(pending.input, null);
  assert.equal(pending.result.status, "abstain");
  assert.match(pending.result.reason, /different pages or files/);
  assert.equal(pending.sourceChecks[0].approved, false);
  const report = packet(confirmSources(d, pending.sourceChecks[0], true), log, time);
  assert.equal(report.sourceChecks[0].approved, true);
  assert.equal(report.fieldSources["Work 1"].amountDocument?.name, file.name);
  assert.equal(report.fieldSources["Work 1"].completionDocument?.page, 238);
  assert.ok(!JSON.stringify(report).includes("rgba"));
  assert.equal(report.observations[0].source.sha256, file.sha256);
  assert.equal(report.observations[0].source.rotation, 90);
  assert.equal(report.draft.works[0].gross.origin?.kind, "verified");
  assert.equal(report.published.november.regions[0].page, 2);
  assert.deepEqual(report.input?.projects[0].certifiedGrossRupees, ["4000000"]);
  assert.ok(!report.published.january);
});

test("approvals are specific to the documents, pages and links that are being combined", () => {
  const log: Observation[] = (["gross", "year", "completion", "one", "two"] as const).map(
    (field, i) => ({
      id: i + 1,
      field,
      timestamp: "2026-01-31T12:00:00Z",
      source: {
        name: "identical-name.pdf",
        width: 120,
        height: 48,
        rotation: 0,
        box: [30, 40, 150, 88],
        page: 1,
        pageSize: [600, 820],
        sha256: String(i).repeat(64),
      },
    }),
  );
  const link = (ref: number, text: string) => ({ text, origin: { kind: "verified" as const, ref } });
  let draft = insert(openDraft("january"), "gross", 1, link(1, "5000000"), "Contract 1");
  draft = insert(draft, "completion", 1, link(2, "2022"));
  assert.equal(decide(draft, log).result.status, "abstain");
  const [check] = sourceChecks(draft, log);
  assert.equal(check.documents.length, 2);
  draft = confirmSources(draft, check, true);
  assert.equal(decide(draft, log).result.status, "accept");
  const excluded = reconcile({ ...draft, works: [reviseWork(draft.works[0], { count: "no" })] }, log);
  assert.deepEqual(excluded.confirmedSources, []);
  assert.deepEqual(sourceChecks(excluded, log), []);
  const { result } = decide(excluded, log);
  assert(result.status === "accept" && !result.meets);
  const restored = { ...excluded, works: draft.works };
  assert.equal(decide(restored, log).result.status, "abstain");
  assert.equal(sourceChecks(restored, log)[0].approved, false);
  const renamed = { ...draft, works: [reviseWork(draft.works[0], { reference: "Contract 2" })] };
  assert.equal(decide(renamed, log).result.status, "abstain");
  const altered = insert(draft, "gross", 1, link(1, "4500000"));
  assert.equal(decide(altered, log).result.status, "abstain");
  const reverted = insert(reconcile(altered, log), "gross", 1, link(1, "5000000"));
  assert.equal(decide(reverted, log).result.status, "abstain");
  assert.equal(decide(confirmSources(draft, check, false), log).result.status, "abstain");
  const changed = insert(draft, "completion", 1, link(3, "2022-01-01"));
  assert.equal(decide(changed, log).result.status, "abstain");
  log[2].source.sha256 = log[0].source.sha256;
  log[2].source.name = "renamed.pdf";
  assert.equal(sourceChecks(changed, log).length, 0);
  assert.equal(decide(changed, log).result.status, "accept");
  log[2].source.page = 2;
  assert.equal(decide(changed, log).result.status, "abstain");
  log[1].source.page = 3;
  assert.equal(decide(draft, log).result.status, "abstain");
  assert.equal(decide(insert(draft, "completion", 1, link(4, "2022")), log).result.status, "abstain");

  const mixed = insert(openDraft("november", true), "one", 0, link(4, "4800000"));
  const [notice] = sourceChecks(mixed, log);
  assert.equal(notice.workKey, null);
  assert.equal(decide(mixed, log).result.status, "abstain");
  const approved = confirmSources(mixed, notice, true);
  assert.equal(decide(approved, log).result.status, "review");
  const third = reconcile(insert(approved, "two", 0, link(5, "3500000")), log);
  assert.equal(decide(third, log).result.status, "abstain");
  assert.deepEqual(third.confirmedSources, []);
  assert.equal(decide(insert(third, "two", 0, approved.rules.two), log).result.status, "abstain");
  log[3].source.sha256 = sources.november.sha256;
  assert.equal(sourceChecks(mixed, log).length, 0);
  assert.equal(decide(mixed, log).result.status, "abstain"); // Right file, unrelated selection.
  Object.assign(log[3].source, {
    page: 3,
    pageSize: [953, 1348],
    box: [720, 788, 840, 836],
  });
  assert.equal(decide(mixed, log).result.status, "review");
});

test("an unregistered PDF may contain several tender notices even on one page", () => {
  const log: Observation[] = (["deadline", "one"] as const).map((field, i) => ({
    id: i + 1,
    timestamp: "2026-01-31T12:00:00Z",
    field,
    source: {
      name: "notices.pdf",
      sha256: "4".repeat(64),
      page: 1 + i,
      pageSize: [640, 860],
      box: [30, 70, 160, 100],
      rotation: 0,
      width: 130,
      height: 30,
    },
  }));
  const d = openDraft("january", true);
  const rules = { ...d.rules };
  for (const [key, { text }] of Object.entries(rules)) rules[key as keyof typeof rules] = manual(text);
  rules.deadline.origin = { kind: "verified", ref: 1 };
  rules.one.origin = { kind: "verified", ref: 2 };
  const mixed = { ...d, notice: "custom" as const, rules };
  const [check] = sourceChecks(mixed, log);
  assert.equal(check.workKey, null);
  assert.match(check.reason, /different pages or files/);
  assert.equal(decide(mixed, log).result.status, "abstain");
  const verified = confirmSources(mixed, check, true);
  assert.equal(decide(verified, log).result.status, "accept");
  log[1].source.page = 1;
  log[1].source.box = [30, 100, 160, 130];
  assert.match(sourceChecks(verified, log)[0].reason, /different selections on this page/);
  assert.equal(decide(verified, log).result.status, "abstain");
  log[1].source.box = log[0].source.box;
  assert.deepEqual(sourceChecks(mixed, log), []);
});

test("two rows in one PDF cannot silently supply an amount and a more favourable year", () => {
  const time = "2026-01-31T12:00:00Z";
  const log: Observation[] = (["gross", "year"] as const).map((field, i) => ({
    id: i + 1,
    timestamp: time,
    field,
    source: {
      name: "both.pdf",
      sha256: "7".repeat(64),
      page: 1,
      pageSize: [600, 820],
      box: [20, 100 + i * 80, 580, 150 + i * 80],
      rotation: 0,
      width: 560,
      height: 50,
    },
  }));
  const linked = (ref: number, text: string) => ({ text, origin: { kind: "verified" as const, ref } });
  const amount = insert(openDraft("january"), "gross", 1, linked(1, "4000000"), "Contract 1");
  const sameRow = insert(amount, "completion", 1, linked(2, "2025"));
  const wrongRow = insert(amount, "completion", 1, linked(2, "2022"));
  const report = packet(wrongRow, log, time);
  assert.equal(report.input, null);
  assert.equal(report.result.status, "abstain");
  assert.match(report.result.reason, /different selections on this page/);
  const [check] = report.sourceChecks;
  assert.equal(check.documents.length, 1);
  assert.deepEqual(check.documents[0].fields, ["Amount", "Completion"]);
  const approved = confirmSources(wrongRow, check, true);
  const pass = decide(approved, log).result;
  assert(pass.status === "accept" && pass.meets);
  // Even another selection on that page needs its own approval.
  log[1].source.box = [20, 220, 580, 270];
  assert.equal(decide(approved, log).result.status, "abstain");
  log[1].source.box = log[0].source.box;
  const fail = decide(sameRow, log).result;
  assert(fail.status === "accept" && !fail.meets);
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
  // A single 30 lakh work falls short. Counting it as two would pass.
  const single = decide({ ...d, works: d.works.slice(0, 1) }, [one]).result;
  assert(single.status === "accept" && !single.meets);
  for (const shift of [15, 85, 99, 100]) {
    // Shift vertically in the original (x goes left on the rotated page).
    two.source.box = [580 - shift, 10, 680 - shift, 210];
    const report = packet(d, [one, two], one.timestamp);
    if (shift < 100) {
      assert.equal(report.input, null);
      assert.equal(report.result.status, "abstain");
      assert.match(report.result.reason, /overlaps/);
    } else {
      assert(report.result.status === "accept" && report.result.meets);
    }
  }
  two.source.box = [580, 10, 680, 210];
  two.source.page = 2;
  const valid = decide(d, [one, two]);
  assert.equal(valid.result.status, "accept");
  assert.ok(valid.result.meets);
});
