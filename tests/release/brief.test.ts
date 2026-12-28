import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { replay } from "../../scripts/analysis.ts";
import { checkBrief, resultRows } from "../../scripts/brief/check.ts";
import sources from "../../src/records/sources.json" with { type: "json" };
import { repository, site } from "../../src/site.ts";

test("the two-page brief contains the complete replayed table and real case links", async () => {
  const bytes = readFileSync("public/clause-six.pdf");
  const { tables } = replay();
  const rows = resultRows(tables);
  assert.equal(rows.length, 10);
  assert.ok(rows.every((row) => row.length === 10));
  assert.deepEqual(rows[1], [
    "Holdout · rupees",
    "32",
    "30 / 5",
    "0",
    "24",
    "1",
    "95.8%",
    "25%",
    "1",
    "4.00",
  ]);
  const links = await checkBrief(bytes, tables);
  assert.deepEqual(rows[4], [
    "Goa · context",
    "40",
    "40 / 1",
    "2",
    "23",
    "0",
    "100%",
    "42.5%",
    "0",
    "0.58",
  ]);
  assert.ok(links.has(`${site}/evaluation/#answer/dateAcross/2/goa-30`));
  assert.ok(links.has(`${repository}/blob/main/evidence/records/predictions.jsonl#L12`));
  assert.ok(links.has(`${site}/evaluation/#answer/holdout/0/holdout-02`));
  assert.ok(links.has(`${site}/report/#browser-run`));
  assert.ok([...links].every((url) => url.startsWith("https://")));

  // Redirect every January terms annotation to the deadline without shifting PDF offsets.
  const terms = `${sources.january.url}#page=3`;
  const changed = bytes.toString("latin1").replaceAll(terms, `${sources.january.url}#page=2`);
  await assert.rejects(checkBrief(Buffer.from(changed, "latin1"), tables), {
    message: `Missing PDF link on page 1: ${terms}`,
  });
});

test("a missing crop, changed result or preview cannot silently replace the brief", async () => {
  const { tables } = replay();
  const bytes = readFileSync("public/clause-six.pdf");
  assert.throws(() => resultRows({ ...tables, dateDetail: undefined }), /Missing table/);
  await assert.rejects(checkBrief(bytes, tables, true), /title or preview/);
  tables.holdout!.scores[1].errors++;
  await assert.rejects(checkBrief(bytes, tables), /Printed results differ/);
});
