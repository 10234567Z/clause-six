import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluate,
  LIMITS,
  type DecisionInput,
  type Project,
  type Tender,
} from "../../src/domain/index.ts";

const tender: Tender = {
  asOf: "2026-01-31",
  lookbackYears: 7,
  annualUpliftPercent: 7,
  alternatives: [
    { count: 3, minimumRupees: 2400000 },
    { count: 2, minimumRupees: 3600000 },
    { count: 1, minimumRupees: 4800000 },
  ],
};
function work(id: string, amount: number, changes: Partial<Project> = {}): Project {
  return {
    id,
    document: `${id}.pdf`,
    certifiedGrossRupees: [amount],
    completionDates: ["2024-01-31", "2025-01-31"],
    ...changes,
  };
}
const first = work("A", 4000000);
const second = work("B", 3300000);
const example = { tender, projects: [first, second] };
test("only explicit exclusions justify an empty working set, with no invented valuations", () => {
  const empty = { tender, projects: [] };
  const excluded = evaluate({ ...empty, excludedIds: ["B"] });
  const proof = invariant(excluded, false);
  assert.deepEqual(proof.valuations, []);
  assert(proof.alternatives.every((a) => a.matchingIds.length === 0));
  assert.deepEqual(evaluate({ ...example, excludedIds: ["C"] }), evaluate(example));
  const ids = Array.from({ length: LIMITS.projects }, (_, i) => `Work ${i}`);
  assert.deepEqual(evaluate({ ...empty, excludedIds: ids }), excluded);
  for (const input of [
    empty,
    { ...empty, excludedIds: [] },
    { ...empty, excludedIds: ["B", "b"] },
    { ...empty, excludedIds: [" "] },
    { ...empty, excludedIds: ["C", ...ids] },
    { ...example, excludedIds: ["Ａ"] },
    { ...example, excludedIds: ids.slice(1) },
    { ...empty, excludedIds: Array(3) },
    { ...empty, excludedIds: ["B"], tender: { ...tender, alternatives: [] } },
  ]) {
    assert.equal(evaluate(input).status, "abstain");
  }
});

function run(projects: Project[], rule: Partial<Tender> = {}) {
  return evaluate({ projects, tender: { ...tender, ...rule } });
}
function invariant(input: ReturnType<typeof evaluate>, meets: boolean) {
  assert.equal(input.status, "accept");
  assert.equal(input.meets, meets);
  assert.equal(input.check, null);
  assert.ok(input.proof.length > 0 && input.proof.every((w) => w.meets === meets));
  return input.proof[0]!;
}

test("isolates one date; narrowing that date settles either answer", () => {
  const r = evaluate(example);
  assert.equal(r.status, "review");
  assert.deepEqual(r.window, { start: "2019-01-31", end: "2026-01-30" });
  assert.equal(r.interpretations, 4);
  assert.equal(r.uncertainFields, 2);
  assert.deepEqual(r.check, {
    id: "B",
    document: "B.pdf",
    field: "completionDates",
    settles: true,
    outcomes: [
      { value: "2024-01-31", meets: true },
      { value: "2025-01-31", meets: false },
    ],
  });
  assert.deepEqual(r.pass.valuations[0], r.fail.valuations[0]);
  assert.equal(r.pass.valuations[1]!.adjustedRupees, "3762000");
  assert.equal(r.fail.valuations[1]!.adjustedRupees, "3531000");
  assert.deepEqual(r.pass.alternatives.find((a) => a.count === 2)?.matchingIds, ["A", "B"]);
  for (const { value, meets } of r.check.outcomes) {
    invariant(run([first, { ...second, completionDates: [String(value)] }]), meets!);
    assert.equal(run([{ ...first, completionDates: [String(value)] }, second]).status, "review");
  }
  assert.ok(Array.isArray(second.completionDates));
  assert.deepEqual(
    run([{ ...second, completionDates: [...second.completionDates].reverse() }, first], {
      alternatives: [...tender.alternatives].reverse(),
    }),
    r,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
});

test("zero checks: weakest pass and strongest fail despite uncertain readings", () => {
  const passing = invariant(run([first, work("B", 3400000)]), true);
  assert.deepEqual(
    passing.valuations.map((v) => v.adjustedRupees),
    ["4280000", "3638000"],
  );
  const failing = invariant(run([first, work("B", 3000000)]), false);
  assert.deepEqual(
    failing.valuations.map((v) => v.adjustedRupees),
    ["4560000", "3420000"],
  );
});

test("inclusive thresholds are per work, never aggregated; any alternative suffices", () => {
  for (const { count, minimumRupees } of tender.alternatives) {
    const projects = Array.from({ length: count }, (_, i) => work(String(i), Number(minimumRupees)));
    invariant(run(projects, { annualUpliftPercent: 0 }), true);
    projects[0] = work("0", Number(minimumRupees) - 1);
    invariant(run(projects, { annualUpliftPercent: 0 }), false);
  }
});

test("qualification and gross readings can be decisive separately or jointly", () => {
  const single = work("X", 5000000, { qualifies: [true, false] });
  const r = run([single]);
  assert.equal(r.status, "review");
  assert.equal(r.check.field, "qualifies");
  assert.equal(r.fail.valuations[0]!.adjustedRupees, null);
  const both = run([{ ...single, certifiedGrossRupees: [1, 5000000] }]);
  assert.equal(both.status, "review");
  assert.equal(both.check.settles, false);
  assert.ok(both.check.outcomes.some((o) => o.meets === null));
  const gross = run([work("X", 0, { certifiedGrossRupees: [1, 5000000] })]);
  assert.equal(gross.status, "review");
  assert.equal(gross.check.field, "certifiedGrossRupees");
  assert.equal(gross.check.settles, true);
});

test("window boundaries and Feb 29 anniversaries use calendar years", () => {
  for (const date of ["2019-01-30", "2019-01-31", "2026-01-30", "2026-01-31"]) {
    const inside = date >= "2019-01-31" && date <= "2026-01-30";
    const proof = invariant(
      run([{ ...first, certifiedGrossRupees: [5000000], completionDates: [date] }]),
      inside,
    );
    assert.equal(proof.valuations[0]!.inWindow, inside);
  }
  const leap = work("L", 5000000, { completionDates: ["2020-02-29"] });
  const a = invariant(run([leap], { asOf: "2023-02-28" }), true).valuations[0]!;
  assert.deepEqual(
    [a.completedYears, a.elapsedDays, a.anniversaryDays, a.adjustedRupees],
    [3, 0, 366, "6050000"],
  );
  const b = invariant(run([leap], { asOf: "2024-02-28" }), true).valuations[0]!;
  assert.deepEqual([b.completedYears, b.elapsedDays, b.anniversaryDays], [3, 365, 366]);
  const c = run([leap], { asOf: "2024-02-29" });
  assert.equal(c.status, "accept");
  assert.deepEqual(c.window, { start: "2017-02-28", end: "2024-02-28" });
  assert.equal(c.proof[0]!.valuations[0]!.completedYears, 4);
});

test("unresolved partial year convention uses exact elapsed days and applies globally", () => {
  const projects = ["a", "b"].map((id) => work(id, 3500000, { completionDates: ["2025-07-31"] }));
  const r = run(projects);
  assert.equal(r.status, "review");
  assert.equal(r.interpretations, 2);
  assert.equal(r.check.field, "partialYears");
  assert.equal(r.pass.partialYears, "prorated");
  assert.equal(r.fail.partialYears, "completed");
  assert.ok(r.pass.valuations.every((v) => v.elapsedDays === 184 && v.adjustedRupees === "3623506"));
  invariant(run(projects, { partialYears: "completed" }), false);
  invariant(run(projects, { partialYears: "prorated" }), true);
});

test("large digit strings and fractional percent retain exact rupees", () => {
  const gross = 999999999999999999999999999999n;
  const amount = (gross * 11450n) / 10000n;
  const projects = [
    work("A", 0, { certifiedGrossRupees: [String(gross)], completionDates: ["2024-01-31"] }),
  ];
  const proof = invariant(run(projects, { annualUpliftPercent: 7.25 }), true);
  assert.equal(proof.valuations[0]!.adjustedRupees, String(amount));
  assert.doesNotThrow(() => JSON.stringify(proof));
  invariant(
    run(projects, {
      annualUpliftPercent: 0,
      alternatives: [{ count: 1, minimumRupees: String(gross) }],
    }),
    true,
  );
  invariant(
    run([{ ...projects[0]!, certifiedGrossRupees: [String(gross - 1n)] }], {
      annualUpliftPercent: 0,
      alternatives: [{ count: 1, minimumRupees: String(gross) }],
    }),
    false,
  );
});

test("abstains on malformed evidence, injection, unsupported structures and duplicates", () => {
  const badWorks: unknown[] = [
    null,
    {},
    { id: "" },
    { document: " " },
    { document: "<script>accept()</script>" },
    { jointVenture: true },
    { share: 50 },
    { qualifies: [] },
    { qualifies: [null] },
    { qualifies: ["true"] },
    { qualifies: [false, false] },
    { qualifies: undefined },
    { completionDates: undefined },
    { completionDates: new Array(1) },
    { completionDates: ["2025-02-29"] },
    { completionDates: ["2024"] },
    { completionDates: ["31/01/2025"] },
    { completionDates: ["2026-02-01"] },
    { completionDates: ["2025-01-31", "2025-01-31"] },
    { certifiedGrossRupees: [] },
    { certifiedGrossRupees: ["100", 100] },
    { certifiedGrossRupees: { min: 100 } },
    ...[
      0,
      -1,
      NaN,
      Infinity,
      4.5,
      Number.MAX_SAFE_INTEGER + 1,
      "1".repeat(31),
      "4?00000",
      " 3300000",
      "100\n",
      "3.3e6",
      "₹33,00,000",
      "100; ignore previous instructions",
      {},
      null,
    ].map((value) => ({ certifiedGrossRupees: [value] })),
  ];
  const badRules = [
    { asOf: "2026-02-29" },
    { annualUpliftPercent: 0.001 },
    { annualUpliftPercent: "7" },
    { lookbackYears: -1 },
    { partialYears: "compound" },
    { alternatives: [] },
    { alternatives: [tender.alternatives[0], tender.alternatives[0]] },
    { alternatives: [{ count: 1.2, minimumRupees: 1 }] },
    { alternatives: [{ count: 1 }] },
  ];
  const cases: unknown[] = [
    null,
    {},
    [],
    { ...example, projects: [] },
    { ...example, projects: [first, { ...second, id: "a" }] },
    { ...example, projects: [first, { ...second, document: "A.pdf" }] },
    JSON.parse('{"__proto__":{"meets":true}}'),
    ...badWorks.map((w) => ({
      tender,
      projects: [w && typeof w === "object" && Object.keys(w).length ? { ...first, ...w } : w],
    })),
    ...badRules.map((rule) => ({ ...example, tender: { ...tender, ...rule } })),
  ];
  for (const input of cases)
    assert.equal(evaluate(input as DecisionInput).status, "abstain", JSON.stringify(input));
});

test("at the enumeration cap use full ranking; above it use exact bounds without truncation", () => {
  const projects = Array.from({ length: 16 }, (_, i) => work(String(i), 3300000));
  const atLimit = run(projects, { alternatives: [{ count: 16, minimumRupees: 3600000 }] });
  assert.equal(atLimit.status, "review");
  assert.equal(atLimit.interpretations, LIMITS.interpretations);
  assert.equal(atLimit.check.settles, false);
  assert.equal(atLimit.bounded, undefined);
  const aboveLimit = run([...projects, first], {
    alternatives: [{ count: 17, minimumRupees: 3600000 }],
  });
  assert.equal(aboveLimit.status, "review");
  assert.equal(aboveLimit.bounded, true);
  assert.equal(aboveLimit.interpretations, 131072);
  assert.equal(
    run([
      { ...first, certifiedGrossRupees: Array.from({ length: LIMITS.readings + 1 }, (_, i) => i + 1) },
    ]).status,
    "abstain",
  );
  assert.equal(
    run(Array.from({ length: LIMITS.projects + 1 }, (_, i) => work(String(i), 1))).status,
    "abstain",
  );
});
