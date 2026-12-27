import assert from "node:assert/strict";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { evaluate, type Project, type Witness } from "../../src/domain/index.ts";

type View = { completionDates: string; certifiedGrossRupees: string; qualifies: boolean };
type World = {
  A: View;
  B: View;
  partialYears: string;
  adjusted: number[];
  meets: boolean;
};

// These dates multiply the product by 366² without contributing to either route.
const padding: Project[] = ["X", "Y"].map((id) => ({
  id,
  document: id,
  completionDates: { year: 2020 },
  certifiedGrossRupees: [999999],
  qualifies: [false],
}));

test("enumeration and bounds isolate valid counterfactuals across a leap-day window", () => {
  const dates = ["2024-02-29", "2023-03-01", "2020-02-29", "2020-02-28"];
  const tender = {
    asOf: "2024-02-29",
    lookbackYears: 4,
    annualUpliftPercent: 10,
    alternatives: [
      { count: 1, minimumRupees: 5124 },
      { count: 2, minimumRupees: 4025 },
    ],
  };
  // A passes alone at 3660 × 1.4. With B, it can also pass at exactly
  // 3660 + 365 under proration, one day before a 366-day anniversary.
  for (const [completionDates, amounts] of [
    [dates, [3660, 3000]],
    [dates, [3660]],
    [["2023-03-01"], [3660, 3000]],
    [["2023-03-01"], [3000]],
    [["2020-02-29"], [3660, 3000]],
    [["2020-02-29"], [3660]],
  ] as const) {
    for (const qualifies of [[true, false], [true]]) {
      const projects = [
        { id: "A", document: "A", completionDates, certifiedGrossRupees: amounts, qualifies },
        {
          id: "B",
          document: "B",
          completionDates: ["2020-02-29"],
          certifiedGrossRupees: [3000],
          qualifies: [true, false],
        },
      ];
      const conventions = completionDates.some((d) => d === "2023-03-01")
        ? ["completed", "prorated"]
        : ["completed"];
      const worlds: World[] = [];
      for (const partialYears of conventions)
        for (const date of completionDates)
          for (const gross of amounts)
            for (const valid of qualifies)
              for (const other of [false, true]) {
                let amount = 0;
                if (valid && date === "2020-02-29") amount = (gross * 14) / 10;
                if (valid && date === "2023-03-01")
                  amount = gross + (partialYears === "prorated" ? Math.floor((gross * 365) / 3660) : 0);
                worlds.push({
                  partialYears,
                  A: { completionDates: date, certifiedGrossRupees: String(gross), qualifies: valid },
                  B: { completionDates: "2020-02-29", certifiedGrossRupees: "3000", qualifies: other },
                  adjusted: [amount, other ? 4200 : 0],
                  meets: amount >= 5124 || (other && amount >= 4025),
                });
              }

      for (const extra of [[], padding]) {
        const result = evaluate({ tender, projects: [...projects, ...extra] });
        if (result.status === "abstain") assert.fail(result.reason);
        assert.equal(result.bounded, extra.length ? true : undefined);
        assert.equal(result.interpretations, worlds.length * 366 ** extra.length);
        const first = worlds[0].meets;
        if (worlds.every((s) => s.meets === first)) {
          assert.equal(result.status, "accept");
          assert.equal(result.meets, first);
          assert.deepEqual(
            result.proof.map((w) => w.partialYears),
            conventions,
          );
          for (const w of result.proof) {
            const options = worlds.filter((s) => s.partialYears === w.partialYears);
            const bound: typeof Math.min = result.meets ? Math.min : Math.max;
            assert.deepEqual(
              w.valuations.map((v) => Number(v.adjustedRupees)),
              [
                ...[0, 1].map((i) => bound(...options.map((s) => s.adjusted[i]))),
                ...extra.map(() => 0),
              ],
            );
          }
          continue;
        }
        assert.equal(result.status, "review");
        const { check, pass, fail } = result;
        const { id, field } = check;
        assert.ok((id === "A" || id === "B") && field !== "partialYears");
        const readings = (w: Witness) =>
          w.valuations.map((v) => ({
            completionDates: v.completionDate,
            certifiedGrossRupees: v.certifiedGrossRupees,
            qualifies: v.qualifies,
          }));
        for (const [w, expected] of [
          [pass, true],
          [fail, false],
        ] as const) {
          assert.equal(w.meets, expected);
          assert.ok(
            worlds.some(
              (s) =>
                s.meets === expected &&
                s.partialYears === w.partialYears &&
                isDeepStrictEqual([s.A, s.B], readings(w).slice(0, 2)) &&
                s.adjusted.every((x, i) => x === Number(w.valuations[i].adjustedRupees)),
            ),
          );
        }
        assert.equal(pass.partialYears, fail.partialYears);
        const changes = readings(pass).flatMap((v, i) =>
          (["completionDates", "certifiedGrossRupees", "qualifies"] as const)
            .filter((key) => v[key] !== readings(fail)[i][key])
            .map((key) => [pass.valuations[i].id, key]),
        );
        assert.deepEqual(changes, [[id, field]]);
        const outcomes = [...new Set(worlds.map((s) => s[id][field]))].sort().map((value) => {
          const answers = new Set(worlds.filter((s) => s[id][field] === value).map((s) => s.meets));
          return { value, meets: answers.size === 1 ? answers.has(true) : null };
        });
        assert.deepEqual(check.outcomes, outcomes);
        assert.equal(
          check.settles,
          outcomes.every((o) => o.meets !== null),
        );
      }
    }
  }
});
