import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, type Project, type Witness } from "../../src/domain/index.ts";

function subsets<T>(values: T[]) {
  return Array.from({ length: 2 ** values.length - 1 }, (_, i) =>
    values.filter((_, j) => ((i + 1) & (1 << j)) !== 0),
  );
}

// Small whole-year inputs permit independent direct arithmetic. The oracle
// enumerates individual readings, including excluded works and threshold ties.
function possibilities(id: string) {
  const cases = [];
  for (const certifiedGrossRupees of subsets([100, 110, 130])) {
    for (const completionDates of subsets(["2024-01-01", "2025-01-01"])) {
      for (const qualifies of subsets([false, true])) {
        const project = {
          id,
          document: id,
          certifiedGrossRupees,
          completionDates,
          qualifies,
        } satisfies Project;
        const readings = [];
        for (const gross of certifiedGrossRupees)
          for (const date of completionDates)
            for (const valid of qualifies) {
              readings.push({
                certifiedGrossRupees: String(gross),
                completionDates: date,
                qualifies: valid,
                amount: valid ? (gross * (date === "2024-01-01" ? 12 : 11)) / 10 : 0,
              });
            }
        cases.push({ project, readings });
      }
    }
  }
  return cases;
}

test("3,969 evidence sets: compare proofs, paired witnesses and every proposed narrowing with brute force", () => {
  const left = possibilities("left");
  const right = possibilities("right");
  let total = 0;
  for (const a of left)
    for (const b of right) {
      total++;
      const result = evaluate({
        tender: {
          asOf: "2026-01-01",
          annualUpliftPercent: 10,
          lookbackYears: 7,
          alternatives: [
            { count: 1, minimumRupees: 150 },
            { count: 2, minimumRupees: 120 },
          ],
        },
        projects: [a.project, b.project],
      });
      const worlds = a.readings.flatMap((x) =>
        b.readings.map((y) => ({
          left: x,
          right: y,
          meets: x.amount >= 150 || y.amount >= 150 || (x.amount >= 120 && y.amount >= 120),
        })),
      );
      const outcomes = new Set(worlds.map((w) => w.meets));
      assert.ok(result.status !== "abstain");
      assert.equal(result.interpretations, worlds.length);
      if (result.status === "accept") {
        assert.equal(outcomes.size, 1);
        assert.ok(outcomes.has(result.meets));
        const bound = result.meets ? Math.min : Math.max;
        const expected = [a, b].map((p) => bound(...p.readings.map((r) => r.amount)));
        assert.deepEqual(
          result.proof[0]!.valuations.map((v) => Number(v.adjustedRupees)),
          expected,
        );
        continue;
      }
      assert.equal(outcomes.size, 2);
      const { check, pass, fail } = result;
      const { field, id } = check;
      assert.ok(field !== "partialYears" && (id === "left" || id === "right"));
      const verify = (w: Witness, expected: boolean) => {
        assert.equal(w.meets, expected);
        const world = worlds.find((pair) =>
          [pair.left, pair.right].every((reading, i) => {
            const v = w.valuations[i]!;
            return (
              reading.certifiedGrossRupees === v.certifiedGrossRupees &&
              reading.completionDates === v.completionDate &&
              reading.qualifies === v.qualifies &&
              reading.amount === Number(v.adjustedRupees)
            );
          }),
        );
        assert.equal(world?.meets, expected);
        return world!;
      };
      const yes = verify(pass, true);
      const no = verify(fail, false);
      const remaining = [];
      for (const key of ["left", "right"] as const) {
        for (const name of ["certifiedGrossRupees", "completionDates", "qualifies"] as const) {
          assert.equal(yes[key][name] !== no[key][name], key === id && name === field);
          if ((key !== id || name !== field) && new Set(worlds.map((w) => w[key][name])).size > 1)
            remaining.push({ id: key, document: key, field: name });
        }
      }
      assert.deepEqual(
        check.followUp,
        remaining.length === 1 && !check.settles ? remaining[0] : undefined,
      );
      assert.equal(check.outcomes.length, new Set(worlds.map((w) => w[id][field])).size);
      for (const { value, meets } of check.outcomes) {
        const narrowed: typeof worlds = worlds.filter((w) => w[id][field] === value);
        assert.ok(narrowed.length);
        assert.equal(
          meets,
          narrowed.every((w) => w.meets) ? true : narrowed.some((w) => w.meets) ? null : false,
        );
      }
      assert.equal(
        check.settles,
        check.outcomes.every((o) => o.meets !== null),
      );
    }
  assert.equal(total, 3969);
});
