import { prompts, fieldGap, normalize, type Pair } from "../reading/protocol.ts";
import {
  checkedReference,
  decide,
  liveProposal,
  partialYearRule,
  questions,
  publicWorkNote,
  type Draft,
  type Field,
  type ReportFormat,
  type Target,
} from "./draft.ts";
import { repository, revision } from "../../reader/browser/weights.ts";
import type { Crop } from "./DocumentPicker.tsx";
import sources from "../records/sources.json" with { type: "json" };
import { citationScale, identify, registeredArea, type RecordId } from "../records/regions.ts";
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
export function publicSources(draft: Draft, observations: readonly Observation[]) {
  const cells = [...Object.values(draft.rules), ...draft.works.flatMap((w) => [w.gross, w.completion])];
  const log = new Map(observations.map((o) => [o.id, o]));
  const documents = new Set<RecordId>();
  const comparisons = new Set<RecordId>();
  for (const { origin } of cells) {
    if (!origin || origin.kind === "manual") continue;
    if (origin.kind === "published") {
      documents.add(origin.record);
      comparisons.add(origin.record);
      continue;
    }
    const row = log.get(origin.ref);
    if (!row) continue;
    const record = identify(row.source.sha256);
    if (!record) continue;
    documents.add(record);
    // A link to another project in this filing still needs its issuer URL.
    // It must not bring Molvan's recorded readings into a new review.
    if (checkedReference(row.source, row.field) !== null) comparisons.add(record);
  }
  for (const { basis } of draft.works) {
    if (!basis) continue;
    documents.add(basis);
    comparisons.add(basis);
  }
  // A fresh review can use the registered row without opening a preset.
  // Retain its history by stable work key even if both links are replaced.
  const prior = new Set<number>();
  for (const { source, field, applications } of observations) {
    if (source.sha256 !== sources.molvan.sha256 || checkedReference(source, field) === null) continue;
    for (const application of applications ?? [])
      if (application.workKey !== null) prior.add(application.workKey);
  }
  const publicComparisons = draft.works.flatMap((work, i) => {
    const note = publicWorkNote(work, log, prior.has(work.key));
    return note ? [{ work: `Work ${i + 1}`, workKey: work.key, basis: "molvan", note }] : [];
  });
  return { documents, comparisons, publicComparisons };
}

export function packet(
  draft: Draft,
  observations: Observation[],
  now: string,
  recorded: PublicReading[] = [],
  format: ReportFormat = draft.works.some((w) => w.count === "no") ? "clause-six/2" : "clause-six/1",
) {
  const { input, result } = decide(draft, observations, format);
  const { documents, comparisons, publicComparisons } = publicSources(draft, observations);
  const published = Object.fromEntries([...documents].map((key) => [key, sources[key]]));
  return {
    format,
    createdAt: now,
    scope:
      "Conditional amount test only. Verify scope, gross value, dates, identity, similarity and certification separately.",
    precision:
      "Whole rupees. Simple annual uplift. Unspecified partial years: test completed anniversaries and anniversary-day proration.",
    partialYearRule: partialYearRule(draft),
    precisionChecks: precisionChecks(draft, observations, { input, result }, format),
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
      .filter((r) => comparisons.has(r.selection.record))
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
    publicComparisons,
    draft,
    fieldSources: fieldSources(draft, observations),
    sourceChecks: sourceChecks(draft, observations, format),
    input,
    result,
    observations: observations.map(({ field, source, id, timestamp, run, applications }) => {
      // Enumerate metadata explicitly so that a canvas buffer can never be exported by accident.
      const { name, sha256, width, height, page, pageSize, rotation, box, citation } = source;
      const { task, question } = questions[field];
      const record = identify(sha256);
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
          ...(record
            ? { issuer: { record, title: sources[record].title, url: sources[record].url } }
            : {}),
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
              ...liveProposal(source, field, run.pair),
            }
          : { method: "manual" }),
      };
    }),
  };
}
