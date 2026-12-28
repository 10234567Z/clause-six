/** Read-only comparison. Recompute both reports from the traces, including
 * failure IDs. Never compare elapsed time as a correctness test. */
import { statSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assess } from "../src/reading/protocol.ts";
import { analyze, replay } from "./analysis.ts";
import { privateDirectory } from "./infer.ts";
import { grid, rankFirstAnswers, type FieldTrial } from "./scoring.ts";
import { subsets, type Subset } from "./traces.ts";

type Report = ReturnType<typeof analyze>;

function metrics(report: Report): Record<string, unknown> {
  // Raw answers, gaps and all seven verdicts per field are compared separately.
  const aggregate = Object.entries(report.data).filter(([key]) => !key.endsWith("ById"));
  const mean = Object.entries(report.meanLog).map(([key, rows]) => [`${key}MeanLog`, rows]);
  return Object.fromEntries([...aggregate, ...mean, ["claims", report.extra.claims]]);
}

export function differences(archive: Report, run: Report) {
  const answers: string[] = [];
  const verdicts: string[] = [];
  const selections: string[] = [];
  let tokens = 0;
  let maxGap = 0;
  let maxLogprob = 0;
  function decisions(a: FieldTrial, b: FieldTrial) {
    const changed = grid.filter(
      (gate) => !isDeepStrictEqual(assess(a.task, a.reads, gate), assess(b.task, b.reads, gate)),
    );
    if (changed.length) verdicts.push(`${a.id} (rules: ${changed.join(", ")})`);
  }
  for (const [id, recorded] of archive.fields) {
    const fresh = run.fields.get(id)!;
    // Both sets have already passed the same frozen identity and ordering checks.
    for (const [index, a] of recorded.entries()) {
      const b = fresh[index];
      decisions(a, b);
      // The paired comparison reuses the two first answers, already compared
      // in their original context and detail rows.
      if (id === "dateAcross") continue;
      for (const [view, left] of a.reads.entries()) {
        const right = b.reads[view];
        const changed = (["text", "tokens", "truncated"] as const).filter(
          (key) => left[key] !== right[key],
        );
        if (changed.length) {
          answers.push(`${a.id} prompt ${view + 1}: ${changed.join(", ")}`);
          continue;
        }
        for (let i = 0; i < left.tokens; i++) {
          tokens++;
          maxGap = Math.max(maxGap, Math.abs(left.margins[i] - right.margins[i]));
          maxLogprob = Math.max(maxLogprob, Math.abs(left.logprobs[i] - right.logprobs[i]));
        }
      }
    }
    // A ranked baseline can replace one correct selection with another.
    // Check membership here. The published ranked failure lists below also
    // preserve the order in which incorrect answers appeared in the ranking.
    for (const method of ["minimumGap", "meanLogprob"] as const) {
      const left = rankFirstAnswers(recorded, method).map((row) => row.id);
      const right = rankFirstAnswers(fresh, method).map((row) => row.id);
      for (const [i, { gate, accepted }] of archive.tables[id]!.budget.entries()) {
        const previous = new Set(left.slice(0, accepted));
        const next = new Set(right.slice(0, run.tables[id]!.budget[i].accepted));
        if (isDeepStrictEqual(previous, next)) continue;
        const removed = [...previous.difference(next)];
        const added = [...next.difference(previous)];
        selections.push(`${id} ${method} rule ${gate}: out [${removed}], in [${added}]`);
      }
    }
  }
  const before = metrics(archive);
  const after = metrics(run);
  const untimed = (value: unknown) =>
    JSON.stringify(value, (key, v) => (key === "seconds" ? undefined : v));
  const changed = Object.keys(before).filter((key) => untimed(before[key]) !== untimed(after[key]));
  return { answers, verdicts, selections, changed, tokens, maxGap, maxLogprob };
}

function compare(dir: string, scopes: readonly Subset[]) {
  const root = privateDirectory(dir);
  for (const scope of scopes) {
    const file = (folder: string) =>
      statSync(join(folder, scope, "predictions.jsonl"), { bigint: true, throwIfNoEntry: false });
    const a = file("evidence");
    const b = file(root);
    if (!a?.isFile()) throw Error(`Missing archive: evidence/${scope}/predictions.jsonl`);
    if (!b?.isFile() || (a.dev === b.dev && a.ino === b.ino))
      throw Error(`Supply separate ${scope} predictions from a completed run.`);
  }
  const archive = replay(scopes);
  const run = analyze(root, scopes);
  const { answers, verdicts, selections, changed, tokens, maxGap, maxLogprob } = differences(
    archive,
    run,
  );
  const time = (report: Report) => (report.requests.totalMs / 1000).toFixed(3);
  console.log(
    `${run.requests.pairs * 2} responses. Model seconds: archive ${time(archive)}, run ${time(run)}.`,
  );
  if (tokens)
    console.log(
      `Largest absolute changes on ${tokens} tokens in matching responses: gap ${maxGap}, log probability ${maxLogprob}.`,
    );
  for (const answer of answers) console.error(`Response changed: ${answer}`);
  for (const verdict of verdicts) console.error(`Decision changed: ${verdict}`);
  for (const selection of selections) console.error(`Ranked selection changed: ${selection}`);
  if (changed.length) console.error(`Scores or failure lists changed: ${changed.join(", ")}`);
  if (answers.length || verdicts.length || selections.length || changed.length) return 1;
  console.log(
    "Answer text, token counts, truncation, decisions at every rule, ranked selections, scores and failure lists agree with the archive.",
  );
  return 0;
}

if (import.meta.main) {
  const [dir, scope = "all", ...rest] = process.argv.slice(2);
  const selected = subsets.filter((key) => scope === "all" || key === scope);
  if (!dir || !selected.length || rest.length) {
    console.error(`Usage: node scripts/compare-run.ts RUN [all|${subsets.join("|")}]`);
    process.exitCode = 2;
  } else {
    process.exitCode = compare(dir, selected);
  }
}
