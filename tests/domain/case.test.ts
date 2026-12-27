import test from "node:test";
import assert from "node:assert/strict";
import { calendarDays, evaluate } from "../../src/domain/index.ts";
import { valuation, comparison, dateGap, deadlines, notices } from "../../src/records/case.ts";
import { day, money, paise } from "../../src/ui/format.ts";

test("the two original bid deadlines are 73 days apart", () => {
  assert.equal(dateGap, 73);
  assert.equal(day(deadlines.november), "19 Nov 2025");
  assert.equal(day(deadlines.january), "31 Jan 2026");
  assert.equal(money("3980000"), "₹39,80,000");
});
test("the public record view rounds the paise only for display", () => {
  const at = (date: string) => valuation("november", date, "prorated");
  assert.equal(paise(at("2022-12-09").paise), "₹48,00,534.25");
  assert.equal(paise(at("2022-12-10").paise), "₹47,99,770.96");
  assert.equal(paise(at("2022-12-10").delta), "−₹229.04");
  assert.equal(paise(valuation("january", "2022-12-31", "prorated").paise), "₹48,39,461.92");
  assert.equal(paise(valuation("january", "2022-12-31", "completed").paise), "₹48,15,800.00");
});
test("sensitivity to print precision covers both endpoints and both conventions", () => {
  for (const [gross, latest] of [
    [3975000, 1],
    [3980000, 9],
    [3985000, 17],
  ] as const) {
    const allDays = calendarDays(2022);
    for (const notice of notices)
      for (const mode of ["completed", "prorated"] as const) {
        const decision = evaluate(comparison(notice, mode, gross));
        const passing = allDays.filter((date) => valuation(notice, date, mode, gross).meets);
        assert.equal(
          passing.at(-1),
          notice === "january"
            ? "2022-12-31"
            : mode === "completed"
              ? "2022-11-19"
              : `2022-12-${String(latest).padStart(2, "0")}`,
        );
        assert.deepEqual(passing, allDays.slice(0, passing.length));
        assert.equal(decision.status, notice === "january" ? "accept" : "review");
        if (decision.status === "review")
          assert.deepEqual(
            decision.check.outcomes.filter((o) => o.meets).map((o) => o.value),
            passing,
          );
      }
  }
});
