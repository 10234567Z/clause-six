import {
  amounts,
  deskValue,
  isWork,
  linkProblem,
  matchesSelection,
  questions,
  ruleKeys,
  sourceReference,
  tenderRules,
  type Cell,
  type Target,
} from "./draft.ts";
import { packet, type Observation } from "./evidence.ts";
import { reconcile } from "./source-checks.ts";
import { LIMITS } from "../domain/validate.ts";
import { prompts } from "../reading/protocol.ts";
import { recordIds } from "../records/regions.ts";
import type { PublicReading } from "../../scripts/source-traces.ts";

type Report = ReturnType<typeof packet>;
type Entry = Report["observations"][number];
export const reportLimit = 32 * 1024 * 1024;
const integer = (n: number) => Number.isSafeInteger(n) && n > 0;
const digest = (s: string) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
const time = (s: string) =>
  typeof s === "string" && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const only = (o: object, keys: string) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).every((k) => keys.split(" ").includes(k));

export class ReportProblem extends Error {
  constructor(
    message = "Cannot replay this report. Check the file, code version and public evidence.",
  ) {
    super(message);
  }
}
function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new ReportProblem(why);
}

// Compare JSON data without depending on object key order. The expected
// preset and reconciled approvals bound the depth even for malformed input.
function same(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object") return false;
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  const keys = Object.keys(expected);
  return (
    Object.keys(actual).length === keys.length &&
    keys.every(
      (k) => Object.hasOwn(actual, k) && same(Reflect.get(actual, k), Reflect.get(expected, k)),
    )
  );
}

function observation(
  entry: Entry,
  index: number,
  nextWorkKey: number,
  previous?: Observation["run"],
): Observation {
  const { id, timestamp, field, applications } = entry;
  const bad = `Invalid source ${index + 1}.`;
  check(
    id === index + 1 && time(timestamp) && typeof field === "string" && Object.hasOwn(questions, field),
    bad,
  );
  const { name, sha256, page, pageSize, rotation, box, width, height, citation } = entry.source;
  check(typeof name === "string" && digest(sha256) && integer(page), bad);
  check([0, 90, 180, 270].includes(rotation) && integer(width) && integer(height), bad);
  check(Array.isArray(pageSize) && pageSize.length === 2 && pageSize.every(integer), bad);
  check(Array.isArray(box) && box.length === 4 && box.every(Number.isSafeInteger), bad);
  const [l, t, r, b] = box;
  check(l >= 0 && t >= 0 && l < r && t < b && r <= pageSize[0] && b <= pageSize[1], bad);
  const source: Observation["source"] = { name, sha256, page, pageSize, rotation, box, width, height };
  if (citation) {
    const { record, region } = citation;
    check(recordIds.includes(record) && Number.isInteger(region) && region >= 0, bad);
    source.citation = { record, region };
  } else check(r - l === width && b - t === height, bad);
  const row: Observation = { id, timestamp, field, source, applications };
  check(matchesSelection(row), bad);
  if ("pair" in entry) {
    const { kernel, seconds, pair, prefixCached, rgbSha256 } = entry;
    check(["fused", "simd"].includes(kernel) && digest(rgbSha256), bad);
    check(
      typeof prefixCached === "boolean" &&
        (!prefixCached || (previous?.rgbSha256 === rgbSha256 && previous.kernel === kernel)),
      bad,
    );
    check(Array.isArray(pair) && pair.length === 2 && Number.isFinite(seconds), bad);
    const { task, question } = questions[field];
    const limits = prompts(task, question);
    for (const [i, read] of pair.entries()) {
      const { tokens, margins, text, margin, truncated } = read;
      check(only(read, "tokens margins text margin truncated seconds"), bad);
      check(typeof text === "string" && (tokens !== 0 || !text), bad);
      check(Array.isArray(margins) && tokens === margins.length && tokens <= limits[i].max_tokens, bad);
      check(
        margins.every((v) => Number.isFinite(v) && v >= 0),
        bad,
      );
      check(margin === (tokens ? Math.min(...margins) : null), bad);
      check(truncated === (tokens === limits[i].max_tokens), bad);
      check(Number.isFinite(read.seconds) && read.seconds >= 0, bad);
    }
    check(seconds + 1e-6 >= pair[0].seconds + pair[1].seconds, bad);
    row.run = { kernel, seconds, pair, prefixCached, rgbSha256 };
  }
  check(Array.isArray(applications) && (row.run || applications.length), bad);
  const log = new Map([[id, row]]);
  for (const a of applications) {
    check(only(a, "timestamp target workKey label method entered value"), bad);
    check(
      time(a.timestamp) && typeof a.label === "string" && a.target === questions[field].target,
      bad,
    );
    // Replacing a work resets the current selection. Earlier applications can
    // still refer to a deleted work, but never to an unissued or different key.
    check(
      isWork(a.target)
        ? a.workKey !== null &&
            integer(a.workKey) &&
            a.workKey < nextWorkKey &&
            a.workKey === applications[0].workKey
        : a.workKey === null && a.label === "Tender",
      bad,
    );
    check(["open", "verified", "patram"].includes(a.method), bad);
    check(a.method === "open" ? a.value === null : typeof a.value === "string", bad);
    if (a.method === "verified")
      check(typeof a.entered === "string" && deskValue(field, a.entered) === a.value, bad);
    else check(a.entered === undefined, bad);
    const cell: Cell = { text: a.value ?? "", origin: { kind: a.method, ref: id } };
    check(!linkProblem(cell, a.target, log), bad);
  }
  return row;
}

function rebuild(text: string, readings: PublicReading[]) {
  const saved: Report = JSON.parse(text);
  const { draft, createdAt, observations } = saved;
  const bad = "Invalid desk inputs or source links.";
  const { format } = saved;
  check(
    (format === "clause-six/1" || format === "clause-six/2") && time(createdAt),
    "Unsupported report.",
  );
  const { works, nextWorkKey } = draft;
  check(integer(nextWorkKey), bad);
  check(Array.isArray(observations), bad);
  const log = new Map<number, Observation>();
  // Starting a new reading or changing the selection closes the previous
  // one. An unapplied reading does not supersede a link. Use source order
  // and stable work keys, never filenames, wall-clock times or row numbers.
  const latest = new Map<string, number>();
  let previous: Observation["run"];
  for (const [i, entry] of observations.entries()) {
    const row = observation(entry, i, nextWorkKey, previous);
    log.set(row.id, row);
    const application = row.applications?.at(-1);
    if (application) latest.set(`${application.workKey}:${application.target}`, row.id);
    if (row.run) previous = row.run;
  }
  const rows = Array.from(log.values());
  check(
    only(draft, "notice rules omitted convention works nextWorkKey independent confirmedSources"),
    bad,
  );
  check(["november", "january", "custom"].includes(draft.notice), bad);
  check(["both", "completed", "prorated"].includes(draft.convention), bad);
  check(only(draft.rules, ruleKeys.join(" ")) && typeof draft.independent === "boolean", bad);
  check(Array.isArray(draft.omitted) && new Set(draft.omitted).size === draft.omitted.length, bad);
  check(
    draft.omitted.every((k) => amounts.includes(k) && !draft.rules[k].text.trim()),
    bad,
  );
  if (draft.notice !== "custom") check(same(draft.rules, tenderRules(draft.notice)), bad);
  function link(cell: Cell, target: Target, workKey: number | null) {
    const { text, origin } = cell;
    check(only(cell, "text origin") && typeof text === "string" && text.length <= 1024, bad);
    if (!origin) return check(origin === undefined && !text, bad);
    check(["manual", "published", "patram", "verified", "open"].includes(origin.kind), bad);
    if (origin.kind === "manual") return check(only(origin, "kind"), bad);
    const applied = latest.get(`${workKey}:${target}`);
    if (origin.kind === "published") {
      check(only(origin, "kind record") && recordIds.includes(origin.record), bad);
      // Choosing a notice can restore its preset terms with the log intact.
      // Opening a preset work always starts a new review and clears that log.
      check(workKey === null || applied === undefined, bad);
    } else {
      check(only(origin, "kind ref") && integer(origin.ref), bad);
      check(applied === origin.ref, bad);
      const last = log.get(origin.ref)?.applications?.at(-1);
      check(
        last && last.target === target && last.workKey === workKey && last.method === origin.kind,
        bad,
      );
      check((last.value ?? "") === text, bad);
    }
    check(!linkProblem(cell, target, log), bad);
  }
  for (const k of ruleKeys) link(draft.rules[k], k, null);
  check(Array.isArray(works) && works.length > 0 && works.length <= LIMITS.projects, bad);
  for (const [i, w] of works.entries()) {
    check(only(w, "key reference sourceNames basis gross completion open count"), bad);
    check(integer(w.key) && w.key < nextWorkKey && (!i || works[i - 1].key < w.key), bad);
    check(typeof w.reference === "string" && w.reference.length <= 256, bad);
    check(w.basis === undefined || w.basis === "molvan", bad);
    check(typeof w.open === "boolean" && ["yes", "no", "unclear"].includes(w.count), bad);
    check(w.open ? !w.gross.text : w.gross.origin?.kind !== "open", bad);
    link(w.gross, "gross", w.key);
    link(w.completion, "completion", w.key);
    if (w.sourceNames !== undefined) {
      check(only(w.sourceNames, "gross completion"), bad);
      check(w.reference === (w.sourceNames.gross ?? w.sourceNames.completion), bad);
      for (const key of ["gross", "completion"] as const) {
        const value = w.sourceNames[key];
        if (value === undefined) continue;
        const { origin } = w[key];
        check(origin && "ref" in origin && value === sourceReference(log.get(origin.ref)!.source), bad);
      }
    }
  }
  if (format === "clause-six/2")
    check(
      works.some((w) => w.count === "no"),
      bad,
    );
  check(Array.isArray(draft.confirmedSources) && same(draft, reconcile(draft, rows, format)), bad);
  const result = packet(draft, rows, createdAt, readings, format);
  // Insist on the original download format. In particular a second JSON
  // property with the same name must not silently hide the first.
  check(
    JSON.stringify(result, null, 2) + "\n" === text,
    "Report differs from replay. Use the original download and matching code version.",
  );
  return { report: result, rows };
}

/** Replay against trusted public readings from the same release. Never resolve
 * a path or URL from the report. Only return rows after the exact text check. */
export function rebuildReport(
  text: string,
  readings: PublicReading[],
): { report: Report; rows: Observation[] } {
  try {
    // A UTF-16 code unit takes at most three UTF-8 bytes. Avoid allocating
    // a second full copy for ordinary reports or obviously oversized input.
    check(
      text.length <= reportLimit &&
        (text.length * 3 <= reportLimit || new TextEncoder().encode(text).length <= reportLimit),
      "Report exceeds 32 MiB.",
    );
    return rebuild(text, readings);
  } catch (err) {
    // A JSON parser error can include private text from the selected file.
    if (err instanceof ReportProblem) throw err;
    throw new ReportProblem();
  }
}
