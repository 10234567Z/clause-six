/** Offline consistency check for a desk download. Never open paths or URLs
 * taken from the report. Only the operator can supply an original to hash. */
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { rebuildReport, reportLimit, ReportProblem } from "../src/desk/replay.ts";
import { sourceTraces } from "./source-traces.ts";

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new ReportProblem(why);
}

export function replayReport(text: string) {
  try {
    return rebuildReport(text, sourceTraces()).report;
  } catch (err) {
    if (err instanceof ReportProblem) throw err;
    throw new ReportProblem();
  }
}

function readFile(path: string, max: number) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(file);
    check(stat.isFile() && stat.size <= max, "Expected a regular file within the size limit.");
    const data = Buffer.alloc(stat.size);
    for (let i = 0; i < data.length;) {
      const n = readSync(file, data, i, data.length - i, null);
      check(n > 0, "File changed during the check.");
      i += n;
    }
    check(readSync(file, Buffer.alloc(1)) === 0, "File changed during the check.");
    return data;
  } finally {
    closeSync(file);
  }
}

if (import.meta.main) {
  try {
    const [file, ...originals] = process.argv.slice(2);
    check(file, "Usage: node scripts/check-report.ts REPORT.json [ORIGINAL ...]");
    const report = replayReport(
      new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(readFile(file, reportLimit)),
    );
    const remaining = new Set([
      ...Object.values(report.published).map((doc) => doc.sha256),
      ...report.observations.map((row) => row.source.sha256),
    ]);
    for (const original of originals) {
      const hash = createHash("sha256")
        .update(readFile(original, 128 * 1024 * 1024))
        .digest("hex");
      check(
        remaining.delete(hash),
        "Original not referenced by this report, changed or supplied twice.",
      );
    }
    const { result } = report;
    const decision = result.status === "accept" ? `accept · meets: ${result.meets}` : result.status;
    console.log(`Reproduced amount test: ${decision}.`);
    console.log(`Originals by SHA-256: ${originals.length} matched, ${remaining.size} unchecked.`);
    console.log(
      "Consistency only. Verify the inputs, selected text and reviewer confirmations separately.",
    );
  } catch (err) {
    console.error(err instanceof ReportProblem ? err.message : "Could not read the requested files.");
    process.exitCode = 1;
  }
}
