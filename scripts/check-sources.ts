import { sourceTraces } from "./source-traces.ts";

if (process.argv.length > 3) throw Error("Usage: node scripts/check-sources.ts [RECORD_DIRECTORY]");
const rows = sourceTraces(process.argv[2]);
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
console.log("Public walkthrough only: 14 fields on 7 crops, excluded from the benchmark scores.");
