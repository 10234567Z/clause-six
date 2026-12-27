import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calendarDays,
  evaluate,
  type Check,
  type DecisionInput,
  type Project,
  type Tender,
} from "../../src/domain/index.ts";

const original: Tender = {
  asOf: "2025-11-19",
  lookbackYears: 7,
  annualUpliftPercent: 7,
  alternatives: [
    { count: 1, minimumRupees: 4800000 },
    { count: 2, minimumRupees: 3600000 },
    { count: 3, minimumRupees: 2400000 },
  ],
};
const project: Project = {
  id: "Molvan",
  document: "Completed projects, PDF 238 row 4",
  certifiedGrossRupees: ["3980000"],
  completionDates: { year: 2022 },
};

test("all 365 dates and both partial-year treatments match independent anniversary calculations", () => {
  assert.equal(calendarDays(2024).length, 366);
  const result = evaluate({ tender: original, projects: [project] });
  assert.equal(result.status, "review");
  assert.equal(result.check.field, "completionDates");
  assert.deepEqual(result.check.followUp, { id: null, document: "Tender", field: "partialYears" });
  assert.equal(result.interpretations, 730);
  const days = result.check.outcomes;
  assert.equal(days.length, 365);
  for (const [i, { value, meets }] of days.entries()) {
    const expected = new Date(Date.UTC(2022, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    assert.equal(value, expected);
    const span = expected <= "2022-11-19" ? 3 : 2;
    const extra = Date.parse(original.asOf) - Date.parse(`${2022 + span}${expected.slice(4)}`);
    const worst = 3980000 * (100 + span * 7);
    const best = worst * 365 + 3980000 * 7 * (extra / 86400000);
    assert.equal(meets, worst >= 480000000 ? true : best >= 480000000 * 365 ? null : false);
  }
  assert.equal(days.find((o) => o.meets === null)!.value, "2022-11-20");
  assert.equal(days.find((o) => o.meets === false)!.value, "2022-12-10");
  const later = evaluate({ tender: { ...original, asOf: "2026-01-31" }, projects: [project] });
  assert.equal(later.status, "accept");
  assert.equal(later.meets, true);
  assert.deepEqual(
    later.proof.map((p) => p.valuations[0].adjustedRupees),
    ["4815800", "4839461"],
  );
});

test("unreadable is the full positive rupee line; exact ceiling reaches the threshold", () => {
  const work: Project = {
    ...project,
    certifiedGrossRupees: "unreadable",
    completionDates: ["2022-12-09"],
  };
  const tender = { ...original, partialYears: "prorated" as const };
  const result = evaluate({ tender, projects: [work] });
  assert.equal(result.status, "review");
  assert.equal(result.check.field, "certifiedGrossRupees");
  assert.equal(result.check.outcomes.length, 2);
  assert.equal(result.check.outcomes[0].band?.atLeast, "1");
  assert.equal(result.check.outcomes[1].band?.atMost, null);
  const threshold = BigInt(result.check.outcomes[1].band!.atLeast);
  assert.equal(BigInt(result.check.outcomes[0].band!.atMost!), threshold - 1n);
  for (const amount of [1n, threshold - 1n, threshold, threshold + 1n, 10n ** 29n]) {
    const r = evaluate({ tender, projects: [{ ...work, certifiedGrossRupees: [String(amount)] }] });
    assert.equal(r.status, "accept");
    assert.equal(r.meets, amount >= threshold);
  }
  const certain = evaluate({
    tender,
    projects: [work, { ...work, id: "Other", document: "Other", certifiedGrossRupees: ["5000000"] }],
  });
  assert.equal(certain.status, "accept");
  assert.equal(certain.meets, true);
});

test("partitioning two open amounts preserves every outcome, including a review that needs two checks", () => {
  const tender: Tender = {
    ...original,
    asOf: "2026-01-31",
    annualUpliftPercent: 10,
    alternatives: [
      { count: 1, minimumRupees: 15 },
      { count: 2, minimumRupees: 10 },
    ],
  };
  const mk = (id: string): Project => ({
    id,
    document: id,
    certifiedGrossRupees: "unreadable",
    completionDates: ["2025-01-31"],
  });
  const left = mk("A"),
    right = mk("B");
  const r = evaluate({ tender, projects: [left, right] });
  assert.equal(r.status, "review");
  assert.equal(r.check.settles, false);
  assert.equal(r.interpretations, 9);
  assert.deepEqual(
    r.check.outcomes.map((o) => o.band),
    [
      { atLeast: "1", atMost: "9" },
      { atLeast: "10", atMost: "13" },
      { atLeast: "14", atMost: null },
    ],
  );
  for (let a = 1; a <= 25; a++) {
    const narrowed = evaluate({ tender, projects: [{ ...left, certifiedGrossRupees: [a] }, right] });
    if (a >= 14) {
      assert.equal(narrowed.status, "accept");
      assert.ok(narrowed.meets);
      continue;
    }
    assert.equal(narrowed.status, "review");
    for (let b = 1; b <= 25; b++) {
      const band: Check["outcomes"][number] | undefined = narrowed.check.outcomes.find(
        (o) => Number(o.band!.atLeast) <= b && (!o.band!.atMost || b <= Number(o.band!.atMost)),
      );
      assert.equal(band?.meets, Math.max(a, b) * 11 >= 150 || Math.min(a, b) * 11 >= 100);
    }
  }
});

test("never invent a date from incomplete, future or malformed evidence", () => {
  for (const completionDates of [
    null,
    2022,
    "2022",
    { year: "2022" },
    { year: 2025 },
    { year: 2022, month: 4 },
    [],
  ]) {
    const bad = { tender: original, projects: [{ ...project, completionDates }] };
    assert.equal(evaluate(bad as DecisionInput).status, "abstain");
  }
});
