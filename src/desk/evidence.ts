import { assess, prompts, fieldGap, normalize, type Pair } from "../reading/protocol.ts";
import { decide, questions, publicWorkNote, type Draft, type Field, type Target } from "./draft.ts";
import { repository, revision } from "../../reader/browser/weights.ts";
import type { Crop } from "./DocumentPicker.tsx";
import sources from "../records/sources.json" with { type: "json" };
import { citationScale, registeredArea } from "../records/regions.ts";
import type { PublicReading } from "../../scripts/source-traces.ts";
import { documentFor, sourceChecks } from "./source-checks.ts";
import { precisionChecks } from "./precision.ts";

export type Observation = {
  id: number;
  field: Field;
  source: Omit<Crop, "rgba">;
  timestamp: string;
  run?: { kernel: string; seconds: number; pair: Pair; prefixCached: boolean; rgbSha256: string };
  applications?: Application[];
};

export type Application = {
  timestamp: string;
  target: Target;
  workKey: number | null;
  label: string;
  method: "patram" | "verified" | "open";
  entered?: string;
  value: string | null;
};

export function fieldSources(draft: Draft, observations: readonly Observation[]) {
  const log = new Map(observations.map((o) => [o.id, o]));
  return Object.fromEntries(
    draft.works.map((work, index) => [
      `Work ${index + 1}`,
      {
        workKey: work.key,
        inclusion: work.count,
        amount: work.gross.origin ?? null,
        completion: work.completion.origin ?? null,
        completionYearOnly: normalize("year", work.completion.text),
        amountDocument: documentFor(work.gross.origin, "gross", log),
        completionDocument: documentFor(work.completion.origin, "completion", log),
      },
    ]),
  );
}
export function publicSources(draft: Draft) {
  const cells = [...Object.values(draft.rules), ...draft.works.flatMap((w) => [w.gross, w.completion])];
  const publicIds = new Set(
    cells.flatMap((c) => (c.origin?.kind === "published" ? [c.origin.record] : [])),
  );
  for (const work of draft.works) if (work.basis) publicIds.add(work.basis);
  return publicIds;
}

export function packet(
  draft: Draft,
  observations: Observation[],
  now: string,
  recorded: PublicReading[] = [],
) {
  const { input, result } = decide(draft, observations);
  const publicIds = publicSources(draft);
  const published = Object.fromEntries([...publicIds].map((key) => [key, sources[key]]));
  return {
    format: "clause-six/1",
    createdAt: now,
    scope:
      "Conditional amount test only. Verify scope, gross value, dates, identity, similarity and certification separately.",
    precision:
      "Whole rupees. Simple annual uplift. Unspecified partial years: test completed anniversaries and anniversary-day proration.",
    precisionChecks: precisionChecks(draft, observations, { input, result }),
    assumptions:
      "Count distinct qualifying works as entered. An open amount spans all positive integer rupees. A year includes every calendar day. When completionYearOnly is set, witness dates are examples. Bands in witnesses use their lower endpoint as a representative.",
    statuses:
      "accept: invariant amount result for these inputs. review: verify the requested field. abstain: insufficient or unsupported evidence.",
    reader: {
      repository,
      revision,
      minimumTokenGap: Object.fromEntries(
        Object.entries(questions).map(([key, spec]) => [key, fieldGap(spec.task)]),
      ),
      method: "Two questions on the same 378 px RGB image, greedy decoding",
    },
    published,
    recorded: recorded
      .filter((r) => publicIds.has(r.selection.record))
      .map(({ id, selection, sha256, reads, assessment, checked, matches, task, question }) => ({
        id,
        selection,
        renderer: "PDFium",
        scale: citationScale,
        pngSha256: sha256,
        task,
        prompts: prompts(task, question),
        reads,
        minimumTokenGap: fieldGap(task),
        assessment,
        checked,
        matches,
        scope:
          "Earlier Linux CPU transcription of a public source. The preset uses the independently checked reference.",
      })),
    publicComparisons: draft.works.flatMap((w, i) =>
      w.basis ? [{ work: `Work ${i + 1}`, basis: w.basis, note: publicWorkNote(w) }] : [],
    ),
    draft,
    fieldSources: fieldSources(draft, observations),
    sourceChecks: sourceChecks(draft, observations),
    input,
    result,
    observations: observations.map(({ field, source, id, timestamp, run, applications }) => {
      // Enumerate metadata explicitly so that a canvas buffer can never be exported by accident.
      const { name, sha256, width, height, page, pageSize, rotation, box, citation } = source;
      const { task, question } = questions[field];
      return {
        id,
        timestamp,
        field,
        applications: applications ?? [],
        source: {
          name,
          sha256,
          page,
          pageSize,
          rotation,
          box,
          width,
          height,
          ...(citation
            ? {
                citation: {
                  ...citation,
                  ...registeredArea(citation),
                  scale: citationScale,
                  renderer: "PDF.js",
                },
              }
            : {}),
        },
        ...(run
          ? {
              ...run,
              task,
              question,
              minimumTokenGap: fieldGap(task),
              prompts: prompts(task, question),
              assessment: assess(task, run.pair),
            }
          : { method: "manual" }),
      };
    }),
  };
}
