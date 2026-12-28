import { statSync } from "node:fs";
import { join } from "node:path";
import { sourceTraces, type PublicReading } from "./source-traces.ts";

function differences(row: PublicReading, archived: PublicReading) {
  const changed: string[] = [];
  for (const [i, view] of ["first", "second"].entries()) {
    for (const key of ["text", "truncated"] as const)
      if (row.reads[i][key] !== archived.reads[i][key]) changed.push(`${view}.${key}`);
  }
  for (const key of ["status", "reason", "answer"] as const)
    if (row.assessment[key] !== archived.assessment[key]) changed.push(key);
  return changed;
}

function check(dir: string | undefined, compare: boolean) {
  if (compare && dir) {
    const fresh = statSync(join(dir, "predictions.jsonl"));
    const archive = statSync("evidence/records/predictions.jsonl");
    if (fresh.dev === archive.dev && fresh.ino === archive.ino) {
      console.error("--compare requires a separate record directory.");
      return 2;
    }
  }
  const rows = sourceTraces(dir);
  if (compare) {
    const archived = sourceTraces();
    for (const [i, row] of rows.entries()) {
      const changed = differences(row, archived[i]);
      if (changed.length) {
        console.error(`Archive mismatch for ${row.id}: ${changed.join(", ")}`);
        return 1;
      }
    }
    console.log("Both raw answers, truncation flags and verdicts match the archive for all fields.");
  } else {
    console.table(
      rows.map(({ id, checked, reads, assessment, matches }) => ({
        id,
        checked,
        first: reads[0].text,
        second: reads[1].text,
        status: assessment.status,
        answer: assessment.answer,
        matches,
      })),
    );
  }
  const accepted = rows.filter((row) => row.matches !== null);
  const correct = accepted.filter((row) => row.matches).length;
  console.log(`${correct}/${accepted.length} accepted answers match the checked references.`);
  console.log("Public walkthrough only: 14 fields on 7 crops, excluded from the benchmark scores.");
  return 0;
}

const args = process.argv.slice(2);
const compare = args[0] === "--compare";
if (compare) args.shift();
if (args.length > 1 || (compare && !args.length) || args[0] === "" || args[0]?.startsWith("-")) {
  console.error("Usage: node scripts/check-sources.ts [RECORD_DIRECTORY | --compare RECORD_DIRECTORY]");
  process.exitCode = 2;
} else {
  try {
    process.exitCode = check(args[0], compare);
  } catch {
    console.error("Could not read or validate the public case trace.");
    process.exitCode = 1;
  }
}
