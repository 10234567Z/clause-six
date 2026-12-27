import { assess, prompts, fieldGap, type Pair } from "../reading/protocol.ts";
import { decide, questions, publicWorkNote, type Draft, type Field } from "./draft.ts";
import { repository, revision } from "../../reader/browser/weights.ts";
import type { Crop } from "./DocumentPicker.tsx";
import sources from "../records/sources.json" with { type: "json" };
import { citationScale, registeredArea } from "../records/regions.ts";

export type Observation = {
  id: number;
  field: Field;
  source: Omit<Crop, "rgba">;
  timestamp: string;
  run?: { kernel: string; seconds: number; pair: Pair; prefixCached: boolean; rgbSha256: string };
};

export function packet(draft: Draft, observations: Observation[], now: string) {
  const { input, result } = decide(draft, observations);
  const cells = [...Object.values(draft.rules), ...draft.works.flatMap((w) => [w.gross, w.completion])];
  const publicIds = new Set(
    cells.flatMap((c) => (c.origin?.kind === "published" ? [c.origin.record] : [])),
  );
  for (const work of draft.works) if (work.basis) publicIds.add(work.basis);
  const published = Object.fromEntries([...publicIds].map((key) => [key, sources[key]]));
  return {
    format: "clause-six/1",
    createdAt: now,
    scope:
      "Conditional amount test only. Verify scope, gross value, dates, identity, similarity and certification separately.",
    precision:
      "Whole rupees. Simple annual uplift. Unspecified partial years: test completed anniversaries and anniversary-day proration.",
    assumptions:
      "Count distinct qualifying works as entered. An open amount spans all positive integer rupees. A year includes every calendar day. Bands in witnesses use their lower endpoint as a representative.",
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
    publicComparisons: draft.works.flatMap((w, i) =>
      w.basis ? [{ work: `Work ${i + 1}`, basis: w.basis, note: publicWorkNote(w) }] : [],
    ),
    draft,
    input,
    result,
    observations: observations.map(({ field, source, id, timestamp, run }) => {
      // Enumerate metadata explicitly so that a canvas buffer can never be exported by accident.
      const { name, sha256, width, height, page, pageSize, rotation, box, citation } = source;
      const { task, question } = questions[field];
      return {
        id,
        timestamp,
        field,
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
