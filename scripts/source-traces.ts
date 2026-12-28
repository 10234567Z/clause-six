import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assess } from "../src/reading/protocol.ts";
import { deskValue, isWork, openDraft, questions } from "../src/desk/draft.ts";
import { recordIds, fieldsFor, registeredArea } from "../src/records/regions.ts";
import { printedMillions } from "../src/records/case.ts";
import records from "../src/records/sources.json" with { type: "json" };
import { lines, type RecordRow } from "./infer.ts";
import { bind, inputsFor, publishedLocations, trace, traceLocations } from "./traces.ts";

/** For the independent public case only. A changed issuer crop or prompt
 * must fail the build, even if the two transcriptions would be identical. */
export function referenceFields() {
  const inputs = inputsFor("evaluation", "records");
  const fields = recordIds.flatMap((record) => {
    const draft = openDraft(record === "molvan" ? "november" : record, true);
    return records[record].regions.flatMap((_, region) => {
      const selection = { record, region };
      const area = registeredArea(selection);
      return fieldsFor(selection).map((field, i) => {
        const [key] = area.questions[i];
        const { task, question, target } = questions[field];
        const id = `${record}-${key}`;
        const ref = isWork(target) ? draft.works[0][target] : draft.rules[target];
        const checked = field === "millions" ? printedMillions : ref.text;
        if (deskValue(field, checked) !== ref.text) throw Error(`Unit mismatch for ${id}`);
        return { id, field, selection, checked, task, question, target };
      });
    });
  });
  if (fields.length !== inputs.length) throw Error("Incomplete reference set");
  return fields.map((f, i) => {
    const { sha256 } = inputs[i];
    const spec = bind({ ...f, sha256, image: "" });
    if (
      spec.id !== inputs[i].id ||
      spec.task !== inputs[i].task ||
      spec.promptHash !== inputs[i].promptHash
    )
      throw Error(`Cited field differs from the frozen input: ${f.id}`);
    return { ...f, spec };
  });
}

export function sourceTraces(dir = "evidence/records") {
  const rows = dir === "evidence/records" ? publishedLocations("records") : localReadings(dir);
  const fields = referenceFields();
  if (rows.length !== fields.length) throw Error("All fourteen first-response pairs are required");
  return rows.map((row, i) => {
    const { spec, ...field } = fields[i];
    trace(row, spec, rows[i - 1]?.sha256);
    const assessment = assess(row.task, row.reads);
    const matches =
      assessment.answer === null
        ? null
        : deskValue(field.field, assessment.answer) === deskValue(field.field, field.checked);
    return { ...field, line: row.line, sha256: row.sha256, reads: row.reads, assessment, matches };
  });
}

function localReadings(dir: string) {
  const raw = readFileSync(join(dir, "predictions.jsonl"), "utf8");
  const locations = traceLocations(raw);
  return lines<RecordRow>(raw).map((row, i) => ({ ...row, line: locations[i] }));
}
export type PublicReading = ReturnType<typeof sourceTraces>[number];
