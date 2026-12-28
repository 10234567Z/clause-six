import records from "../records/sources.json" with { type: "json" };
import { molvanFields } from "./selections.ts";
import type { Cell, Draft, Origin, ReportFormat, Target } from "./draft.ts";
import type { Observation } from "./evidence.ts";

type Document = { name: string; page: number; sha256: string };
type Log = ReadonlyMap<number, Observation>;
export function documentFor(origin: Origin | undefined, field: Target, log: Log): Document | null {
  if (!origin || origin.kind === "manual") return null;
  if (origin.kind === "published") {
    const { title, sha256, regions } = records[origin.record];
    const page = origin.record === "molvan" || field === "deadline" ? regions[0].page : regions[1].page;
    return { name: title, page, sha256 };
  }
  const source = log.get(origin.ref)?.source;
  return source ? { name: source.name, page: source.page, sha256: source.sha256 } : null;
}

const labels: Record<Target, string> = {
  gross: "Amount",
  completion: "Completion",
  deadline: "Deadline",
  years: "Lookback",
  rate: "Uplift",
  one: "One work",
  two: "Two works",
  three: "Three works",
};

export type SourceCheck = {
  workKey: number | null;
  id: string;
  incompatible: boolean;
  approved: boolean;
  documents: (Document & { fields: string[] })[];
  reason: string;
};

/** Separate selections in one PDF can describe different contracts or notices.
 * Only the registered originals have known cross-selection relationships. */
function areaFor(origin: Origin, field: Target, log: Log) {
  if (origin.kind === "published") return origin.record;
  if (origin.kind === "manual") return;
  const source = log.get(origin.ref)?.source;
  if (!source) return;
  if (field === "gross" || field === "completion") {
    const registered = molvanFields(source);
    if (registered.includes(field === "gross" ? "millions" : "year")) return "molvan";
  } else {
    for (const key of ["january", "november"] as const)
      if (source.sha256 === records[key].sha256) return key;
  }
  return JSON.stringify([source.rotation, source.pageSize, source.box]);
}

/** Explicitly reconcile different selections in a notice or work.
 * A name can change and unrelated files can share one.
 * Each approval is bound to the actual links in this review session. */
export function sourceChecks(
  draft: Draft,
  observations: readonly Observation[],
  format: ReportFormat = "clause-six/2",
): SourceCheck[] {
  const log = new Map(observations.map((row) => [row.id, row]));
  const checks: SourceCheck[] = [];
  function check(
    cells: Partial<Record<Target, Cell>>,
    workKey: number | null,
    workNumber?: number,
    reference?: string,
  ) {
    const documents = new Map<string, SourceCheck["documents"][number]>();
    const links: (string | number | undefined)[][] = [];
    const areas = new Set<string>();
    for (const key of Object.keys(cells) as Target[]) {
      const origin = cells[key]?.origin;
      if (!origin || origin.kind === "manual") continue;
      const doc = documentFor(origin, key, log);
      if (!doc) continue;
      const location = `${doc.sha256}:${doc.page}`;
      const area = areaFor(origin, key, log);
      if (area) areas.add(area);
      links.push([
        key,
        origin.kind,
        origin.kind === "published" ? origin.record : origin.ref,
        location,
        cells[key]?.text,
        area,
      ]);
      const entry = documents.get(location) ?? { ...doc, fields: [] as string[] };
      entry.fields.push(labels[key]);
      documents.set(location, entry);
    }
    const pages = [...documents.values()];
    if (pages.length < 2 && areas.size < 2) return;
    if (
      workKey === null &&
      [records.january, records.november].some((record) =>
        pages.every((doc) => doc.sha256 === record.sha256),
      )
    )
      return;
    // The two BARC notices have identical amount rules but different tender
    // references. No reviewer confirmation can turn them into one notice.
    const incompatible =
      workKey === null &&
      [records.january, records.november].every((record) =>
        pages.some((doc) => doc.sha256 === record.sha256),
      );
    const id = JSON.stringify([workKey, reference, links]);
    const places =
      pages.length === 1 ? "different selections on this page" : "different pages or files";
    checks.push({
      workKey,
      reason: incompatible
        ? "The November and January BARC notices are different tenders. Choose one notice and replace the conflicting links."
        : workKey === null
          ? `The tender terms come from ${places}. Confirm the notice and revision.`
          : `Work ${workNumber}: the amount and completion come from ${places}. Confirm they describe the same work.`,
      id,
      incompatible,
      approved: !incompatible && draft.confirmedSources.includes(id),
      documents: pages,
    });
  }
  check(draft.rules, null);
  for (const [i, { key, reference, gross, completion, count }] of draft.works.entries()) {
    if (count === "no" && format === "clause-six/2") continue;
    check({ gross, completion }, key, i + 1, reference);
  }
  return checks;
}

export function confirmSources(draft: Draft, check: SourceCheck, approved: boolean): Draft {
  const remaining = draft.confirmedSources.filter((id) => id !== check.id);
  return {
    ...draft,
    confirmedSources: approved && !check.incompatible ? [...remaining, check.id] : remaining,
  };
}

/** Drop obsolete approvals even when an edit removes the last mixed link.
 * Returning to a former combination must require a fresh confirmation. */
export function reconcile(
  draft: Draft,
  observations: readonly Observation[],
  format?: ReportFormat,
): Draft {
  if (!draft.confirmedSources.length) return draft;
  const active = sourceChecks(draft, observations, format).filter((c) => c.approved);
  return { ...draft, confirmedSources: active.map((c) => c.id) };
}
