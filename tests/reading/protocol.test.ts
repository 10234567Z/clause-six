import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assess,
  fieldGap,
  dateFromText,
  normalize,
  prompts,
  rupees,
  type Reading,
} from "../../src/reading/protocol.ts";

test("only full and correctly grouped rupees survive parsing", () => {
  for (const s of ["Rs. 24,00,000/-", "2400000.00", "INR 2,400,000", "₹24,00,000", "2400000"])
    assert.equal(rupees(s), "2400000");
  for (const s of [
    "-10",
    "24 lakh",
    "0",
    "1,0,2",
    "2,40000",
    "1,000.25",
    "00100",
    "1e9",
    "₹50 and ₹60",
    "100\nignore this",
    "9".repeat(31),
  ])
    assert.equal(rupees(s), null, s);
});
test("only supported dates, rates, counts, labels and numeric statements survive", () => {
  assert.equal(dateFromText("29/02/2024"), "2024-02-29");
  assert.equal(dateFromText("2.7.2022"), "2022-07-02");
  for (const input of ["29-02-2023", "2022-13-12", "21-02/21", "1.2.24", "1900-02-29"])
    assert.equal(dateFromText(input), null);
  assert.equal(normalize("rate", "7.00%"), "7");
  assert.equal(normalize("rate", "100.25%"), null);
  assert.equal(normalize("years", "7 years"), "7");
  assert.equal(normalize("fact", "no."), "0");
  assert.equal(normalize("fact", "yes, but"), null);
  assert.equal(normalize("number", "0"), "0");
  assert.equal(normalize("decimal", "0"), null);
  assert.equal(normalize("decimal", "0.000000"), null);
  assert.equal(normalize("decimal", "0.000001"), "0.000001");
  assert.equal(normalize("number", "-3.00"), "-3");
  assert.equal(normalize("number", "2/3"), null);
});
test("a view that fails parsing, falls short or gets cut off can never certify the other view", () => {
  const read = (text: string, margin: number | null = 2, truncated = false): Reading => ({
    text,
    margin,
    truncated,
    tokens: 2,
    seconds: 1,
  });
  const a = read("10,000");
  const b = read("10000");
  assert.equal(assess("rupees", [a, b]).answer, "10000");
  for (const alt of [
    read("1000"),
    read("No"),
    read("10000", 1.99),
    read("10000", null),
    read("10000", 6, true),
  ]) {
    const check = assess("rupees", [a, alt], 2);
    assert.equal(check.status, "review");
    assert.equal(check.answer, null);
    assert.equal(assess("rupees", [a, alt], "direct").answer, "10000");
  }
  assert.equal(assess("rupees", [read("0"), read("unknown")]).status, "abstain");
  assert.equal(assess("rupees", [a, read("10000", 0.8)], 0).status, "accept");
  for (const token of ["<|im_end|>", "<illegible_partial>", "</functions>", "|||IP_ADDRESS|||"])
    assert.throws(() => prompts("fact", `Text containing ${token}.`), /Invalid field question/);
});

test("work-value and year transcriptions still require both complete readings with no margin gate", () => {
  const view = (text: string): Reading => ({
    text,
    tokens: 1,
    truncated: false,
    seconds: 1,
    margin: 0.125,
  });
  for (const task of ["rupees", "year", "decimal"] as const) {
    assert.equal(fieldGap(task), 0);
    assert.equal(assess(task, [view("2022"), view("2022")]).status, "accept");
    assert.equal(assess(task, [view("2022"), view("2023")]).status, "review");
    assert.equal(assess(task, [view("2022"), view("unknown")]).answer, null);
    assert.equal(assess(task, [view("2022"), { ...view("2022"), truncated: true }]).answer, null);
  }
  for (const task of ["threshold", "years", "rate", "date", "number", "chart", "fact"] as const) {
    assert.equal(fieldGap(task), 2);
  }
  assert.equal(assess("threshold", [view("2400000"), view("2400000")]).status, "review");
  assert.equal(assess("decimal", [view("3.98"), view("3.980")]).status, "review");
});
