import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { referenceFile, dateLabels, filingLabels } from "../../scripts/trials.ts";
import { issuerLink } from "../../src/app/evaluation/catalog.ts";

function inputIds(study: "filing" | "dates") {
  return readFileSync(`evaluation/${study}/inputs.jsonl`, "utf8")
    .trimEnd()
    .split("\n")
    .map((line): string => JSON.parse(line).id);
}

test("both filing fields link to the original SEBI PDF page and numbered row", () => {
  const labels = new Map(filingLabels().map((label) => [label.id, label.sourceId]));
  const ids = inputIds("filing");
  assert.equal(ids.length, 44);
  assert.deepEqual(new Set(ids), new Set(labels.keys()));
  const pdf = "https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf";
  for (const line of referenceFile("filing/labels.csv").trimEnd().split("\n").slice(1)) {
    const [page, row] = line.split(",");
    const group = `filing-${row.padStart(2, "0")}`;
    for (const [set, suffix] of [
      ["millions", "value"],
      ["years", "completion"],
    ] as const) {
      const link = issuerLink(set, labels.get(`${group}-${suffix}`));
      assert.deepEqual(link, {
        href: `${pdf}#page=${page}`,
        label: `Krishna Buildspace filing (SEBI) · Original PDF page ${page}, row ${row}`,
      });
    }
  }
});

test("both Goa selections and their comparison cite the date page, skipping page 10", () => {
  const labels = new Map(dateLabels().map((label) => [label.id, label.sourceId]));
  const ids = inputIds("dates");
  assert.equal(ids.length, 80);
  assert.deepEqual(new Set(ids), new Set(labels.keys()));
  assert.ok(!ids.some((id) => id.startsWith("goa-10-")));
  assert.ok(ids.includes("goa-11-context"));
  const pdf =
    "https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf";
  for (const line of referenceFile("dates/labels.csv").trimEnd().split("\n").slice(1)) {
    const [page] = line.split(",");
    const group = `goa-${page.padStart(2, "0")}`;
    const context = labels.get(`${group}-context`);
    const expected = {
      href: `${pdf}#page=${page}`,
      label: `Goa Legislative Assembly · Original PDF page ${page}`,
    };
    assert.deepEqual(issuerLink("dateContext", context), expected);
    assert.deepEqual(issuerLink("dateDetail", labels.get(`${group}-detail`)), expected);
    assert.deepEqual(issuerLink("dateAcross", context), expected);
  }
});

test("other datasets and missing or mismatched locations receive no issuer attribution", () => {
  for (const set of ["rupees", "holdout", "fact", "number", "chart"] as const) {
    assert.equal(issuerLink(set, "PDF p. 238, row 1"), undefined);
    assert.equal(issuerLink(set, "PDF p. 11"), undefined);
  }
  assert.equal(issuerLink("years"), undefined);
  assert.equal(issuerLink("millions", "PDF p. 11"), undefined);
  assert.equal(issuerLink("dateAcross", "PDF p. 238, row 1"), undefined);
  assert.equal(issuerLink("dateContext", "PDF p. 10"), undefined);
});
