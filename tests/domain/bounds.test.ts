import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, type Project, type Tender, type Witness } from "../../src/domain/index.ts";
import { barc } from "../../src/records/case.ts";

const notice = barc("november");
const project = (id: string, value: number | "unreadable", year = 2022): Project => ({
  id,
  document: id,
  completionDates: { year },
  certifiedGrossRupees: value === "unreadable" ? value : [value],
});

function checkWitness(w: Witness, tender: Tender) {
  const r = evaluate({
    tender: { ...tender, partialYears: w.partialYears },
    projects: w.valuations.map((v) => ({
      id: v.id,
      document: v.document,
      certifiedGrossRupees: [v.certifiedGrossRupees],
      completionDates: [v.completionDate],
      qualifies: [v.qualifies],
    })),
  });
  assert.equal(r.status, "accept");
  assert.equal(r.meets, w.meets);
  assert.deepEqual(r.proof[0].alternatives, w.alternatives);
}

test("two reported years: every suggested date matches a separate 365 × 365 × 2 enumeration", () => {
  const projects = [project("A", 2990000), project("B", 2960000)];
  const rule = { ...notice, alternatives: [{ count: 2, minimumRupees: 3600000 }] };
  const r = evaluate({ tender: rule, projects });
  assert.equal(r.status, "review");
  assert.equal(r.bounded, true);
  assert.equal(r.interpretations, 365 * 365 * 2);
  assert.equal(r.check.field, "completionDates");
  assert.equal(r.check.followUp, undefined);
  const which = r.check.id === "A" ? 0 : 1;
  const days = Array.from({ length: 365 }, (_, i) =>
    new Date(Date.UTC(2022, 0, i + 1)).toISOString().slice(0, 10),
  );
  const sets = days.map(() => new Set<boolean>());
  for (const prorate of [false, true]) {
    const enough = [2990000, 2960000].map((p) =>
      days.map((d) => {
        const years = d <= "2022-11-19" ? 3 : 2;
        const anniversary = 2022 + years + d.slice(4);
        const daysInYear = 365;
        const extra = prorate ? (Date.parse("2025-11-19") - Date.parse(anniversary)) / 86400000 : 0;
        // 2022-02-29 is impossible. For these anniversaries the next year has 365 days.
        return p * ((100 + 7 * years) * daysInYear + extra * 7) >= 3600000 * 100 * daysInYear;
      }),
    );
    for (let a = 0; a < 365; a++)
      for (let b = 0; b < 365; b++) sets[which === 0 ? a : b].add(enough[0][a] && enough[1][b]);
  }
  assert.deepEqual(
    r.check.outcomes,
    days.map((value, i) => ({
      value,
      meets: sets[i].size === 2 ? null : sets[i].has(true),
    })),
  );
  checkWitness(r.pass, rule);
  checkWitness(r.fail, rule);
  assert.equal(r.pass.meets, true);
  assert.equal(r.fail.meets, false);
  assert.equal(r.pass.partialYears, r.fail.partialYears);
  assert.deepEqual(r.pass.valuations[1 - which], r.fail.valuations[1 - which]);
});

test("only name the other work when a date would leave exactly one other field open", () => {
  const r = evaluate({
    tender: {
      ...notice,
      partialYears: "completed",
      alternatives: [{ count: 2, minimumRupees: 3600000 }],
    },
    projects: [project("A", 2990000), project("B", 2990000)],
  });
  assert.equal(r.status, "review");
  assert.equal(r.bounded, true);
  assert.equal(r.uncertainFields, 2);
  const other = r.check.id === "A" ? "B" : "A";
  assert.deepEqual(r.check.followUp, { id: other, document: other, field: "completionDates" });
  assert.ok(r.check.outcomes.some((o) => o.meets === null));
});

test("a missing amount and a missing day preserve all possible positive rupees", () => {
  const r = evaluate({ tender: notice, projects: [project("A", "unreadable")] });
  assert.equal(r.status, "review");
  assert.equal(r.bounded, true);
  assert.equal(r.check.field, "certifiedGrossRupees");
  assert.equal(r.check.outcomes.length, 367);
  assert.equal(r.check.outcomes[0].band?.atLeast, "1");
  assert.equal(r.check.outcomes.at(-1)?.band?.atMost, null);
  assert.equal(r.pass.valuations[0].completionDate, r.fail.valuations[0].completionDate);
  const worst = 114 * 365;
  const best = 121 * 365 + 7 * 322;
  let next = 1;
  for (const out of r.check.outcomes) {
    assert.equal(out.band?.atLeast, String(next));
    const end = out.band!.atMost === null ? 1e8 : Number(out.band!.atMost);
    for (const x of [next, end]) {
      const threshold = 4800000 * 36500;
      assert.equal(out.meets, x * worst >= threshold ? true : x * best < threshold ? false : null);
    }
    next = end + 1;
  }
  checkWitness(r.pass, notice);
  checkWitness(r.fail, notice);
});

test("a shared convention can be the only pivotal input even with many dates", () => {
  const projects = [
    { ...project("A", 3980000), completionDates: ["2022-12-09"] },
    project("B", 1, 2024),
    project("C", 1, 2024),
  ];
  const r = evaluate({ tender: notice, projects });
  assert.equal(r.status, "review");
  assert.equal(r.bounded, true);
  assert.equal(r.check.field, "partialYears");
  assert.equal(r.check.settles, true);
  assert.equal(r.interpretations, 366 * 366 * 2);
  assert.deepEqual(
    r.pass.valuations.map((v) => v.completionDate),
    r.fail.valuations.map((v) => v.completionDate),
  );
  checkWitness(r.pass, notice);
  checkWitness(r.fail, notice);
});

test("exact counts even beyond safe integers, with inclusion, lookback and eligibility uncertainty", () => {
  const works = Array.from({ length: 64 }, (_, i) => project("A" + i, 10000000, 2016));
  for (const amount of [1, 10000000]) {
    const projects = [...works.slice(0, 63), project("B", amount)];
    const r = evaluate({ tender: notice, projects });
    assert.equal(r.status, "accept");
    assert.equal(r.bounded, true);
    assert.equal(r.meets, amount === 10000000);
    assert.equal(r.interpretations, String(366n ** 63n * 365n * 2n));
    r.proof.forEach((w) => checkWitness(w, notice));
  }
  const uncertain = { ...project("B", 10000000), qualifies: [true, false] };
  const r = evaluate({ tender: notice, projects: [...works.slice(0, 63), uncertain] });
  assert.equal(r.status, "review");
  assert.equal(r.check.field, "qualifies");
  assert.equal(r.check.id, "B");
  assert.equal(r.check.settles, true);
  assert.deepEqual(r.check.outcomes, [
    { value: false, meets: false },
    { value: true, meets: true },
  ]);
  assert.equal(r.uncertainFields, 66);
  checkWitness(r.pass, notice);
  checkWitness(r.fail, notice);
});
