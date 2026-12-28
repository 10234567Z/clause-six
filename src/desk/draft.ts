import {
  evaluate,
  type Convention,
  type Decision,
  type DecisionInput,
  type Project,
} from "../domain/index.ts";
import {
  assess,
  normalize,
  dateFromText,
  rupees,
  grossQuestion,
  type Pair,
  type Task,
} from "../reading/protocol.ts";
import { barc, baseAmount, comparison, filingYear, type Notice } from "../records/case.ts";
import records from "../records/sources.json" with { type: "json" };
import { amountSelections, clipsMolvan, molvanFields, noticeFields } from "./selections.ts";
import { sourceChecks } from "./source-checks.ts";
import type { Observation } from "./evidence.ts";

export const ruleKeys = ["deadline", "years", "rate", "one", "two", "three"] as const;
export const amounts = ["one", "two", "three"] as const;
export type AmountKey = (typeof amounts)[number];
export type RuleKey = (typeof ruleKeys)[number];
export type Entry = "gross" | "completion";
export type Target = RuleKey | Entry;
export type Field = Target | "year" | "millions" | "submissionEnd";
type FieldSpec = { title: string; task: Task; question: string; target: Target };
export const questions: Record<Field, FieldSpec> = {
  gross: {
    title: "Gross completed value · ₹",
    task: "rupees",
    question: grossQuestion,
    target: "gross",
  },
  completion: {
    title: "Completion date",
    task: "date",
    question: "What is the actual date of completion of the work?",
    target: "completion",
  },
  year: {
    title: "Completion year",
    task: "year",
    question: "What is the calendar year of completion?",
    target: "completion",
  },
  millions: {
    title: "Work completed value · ₹ million",
    task: "decimal",
    question: "What is the Work Completed Value in millions of rupees?",
    target: "gross",
  },
  deadline: {
    title: "Last day to submit",
    task: "date",
    question: "What is the last date for online submission of bids?",
    target: "deadline",
  },
  submissionEnd: {
    title: "End of submission period",
    task: "date",
    question: "What is the submission end date shown after 'to'?",
    target: "deadline",
  },
  years: {
    title: "Lookback period · years",
    task: "years",
    question: "How many years of previous work does this condition cover?",
    target: "years",
  },
  rate: {
    title: "Simple annual uplift · %",
    task: "rate",
    question: "What is the simple annual rate for enhancing the value of work?",
    target: "rate",
  },
  one: {
    title: "Minimum for one work · ₹",
    task: "threshold",
    question: "What minimum rupee amount is required for 1 (One) similar work?",
    target: "one",
  },
  two: {
    title: "Each of two works · ₹",
    task: "threshold",
    question: "For 2 (Two) similar works, what is the minimum value in rupees of each?",
    target: "two",
  },
  three: {
    title: "Each of three works · ₹",
    task: "threshold",
    question: "For 3 (Three) similar works, what is the minimum value in rupees of each?",
    target: "three",
  },
};

export type Origin =
  | { kind: "patram" | "verified" | "open"; ref: number }
  | { kind: "manual" }
  | { kind: "published"; record: Notice | "molvan" };
export type Cell = { text: string; origin?: Origin };
export type Work = {
  key: number;
  reference: string;
  /** Only while the label is derived from active source selections. */
  sourceNames?: Partial<Record<Entry, string>>;
  /** Describes how a work was started, even after both readings have been replaced. */
  basis?: "molvan";
  gross: Cell;
  completion: Cell;
  open: boolean;
  count: "yes" | "no" | "unclear";
};
export type Draft = {
  notice: Notice | "custom";
  rules: Record<RuleKey, Cell>;
  /** A blank threshold is unresolved until a reviewer confirms it is absent. */
  omitted: AmountKey[];
  convention: Convention | "both";
  works: Work[];
  nextWorkKey: number;
  independent: boolean;
  confirmedSources: string[];
};
/** Only reports with explicit exclusions require the second format.
 * Version 1 still validated and enumerated readings on excluded works. */
export type ReportFormat = "clause-six/1" | "clause-six/2";
export const manual = (text: string): Cell => ({
  text,
  ...(text ? { origin: { kind: "manual" } } : {}),
});
export const emptyWork = (key: number): Work => ({
  key,
  reference: "",
  gross: manual(""),
  completion: manual(""),
  open: false,
  count: "yes",
});
export function tenderRules(notice: Draft["notice"]): Draft["rules"] {
  if (notice === "custom")
    return {
      deadline: manual(""),
      years: manual(""),
      rate: manual(""),
      one: manual(""),
      two: manual(""),
      three: manual(""),
    };
  const t = barc(notice);
  const cell = (value: string | number): Cell => ({
    text: String(value),
    origin: { kind: "published", record: notice },
  });
  return {
    deadline: cell(t.asOf),
    years: cell(t.lookbackYears),
    rate: cell(t.annualUpliftPercent),
    one: cell(t.alternatives[0].minimumRupees),
    two: cell(t.alternatives[1].minimumRupees),
    three: cell(t.alternatives[2].minimumRupees),
  };
}
export function openDraft(notice: Draft["notice"] = "custom", includeWork = false): Draft {
  const work = emptyWork(1);
  if (includeWork && notice !== "custom") {
    const p = comparison(notice).projects[0];
    if (p.certifiedGrossRupees === "unreadable" || !("year" in p.completionDates))
      throw Error("Missing filing");
    const origin = { kind: "published" as const, record: "molvan" as const };
    work.reference = p.id;
    work.basis = "molvan";
    work.gross = { text: String(p.certifiedGrossRupees[0]), origin };
    work.completion = { text: String(p.completionDates.year), origin };
  }
  return {
    notice,
    rules: tenderRules(notice),
    omitted: [],
    convention: "both",
    works: [work],
    nextWorkKey: 2,
    independent: false,
    confirmedSources: [],
  };
}
export function omitOption(draft: Draft, key: AmountKey, omit: boolean): Draft {
  if (draft.rules[key].text.trim()) throw Error("Remove the entered threshold first.");
  const others = draft.omitted.filter((v) => v !== key);
  return { ...draft, notice: "custom", omitted: omit ? [...others, key] : others };
}
export function isWork(key: Target): key is Entry {
  return key === "gross" || key === "completion";
}

/** The default work label is reproducible from the linked source. */
export function sourceReference({ name, page }: Pick<Observation["source"], "name" | "page">) {
  return `${name} · p. ${page}`
    .replace(/[\p{C}<>]/gu, "")
    .trim()
    .slice(0, 230);
}

/** The notices provide the annual rate, without specifying a partial-year method. */
export function partialYearRule({ convention, notice }: Draft) {
  if (convention === "both")
    return {
      convention,
      basis: "unspecified",
      note: "Test completed anniversaries and day proration between anniversaries.",
    } as const;
  const method =
    convention === "completed" ? "count completed years only" : "prorate by days between anniversaries";
  const caution =
    notice === "custom"
      ? "Verify this method with the issuer."
      : "The BARC notice leaves partial years unspecified.";
  return { convention, basis: "reviewer", note: `Reviewer assumption: ${method}. ${caution}` } as const;
}

/** A typed work label belongs to the reviewer. A label supplied by the picker
 * follows the linked amount, falling back to the linked date when necessary. */
export function reviseWork(w: Work, patch: Partial<Work>, reference?: string): Work {
  const next = { ...w, ...patch };
  if ("reference" in patch) {
    delete next.sourceNames;
  } else if (w.sourceNames || !w.reference) {
    const names = { ...w.sourceNames };
    for (const key of ["gross", "completion"] as const) {
      if (!(key in patch)) continue;
      if (reference) names[key] = reference;
      else delete names[key];
    }
    next.reference = names.gross ?? names.completion ?? "";
    if (next.reference) next.sourceNames = names;
    else delete next.sourceNames;
  }
  return next;
}

/** Typed edits and linked selections must invalidate the same confirmations.
 * A change confined to a work that stays excluded leaves the active set intact. */
export function updateWork(
  draft: Draft,
  key: number,
  patch: Partial<Pick<Work, "count" | "gross" | "completion" | "reference" | "open">>,
  reference?: string,
): Draft {
  const current = draft.works.find((w) => w.key === key);
  if (!current) throw Error("Choose an existing work record");
  const next = reviseWork(current, patch, reference);
  return {
    ...draft,
    independent: draft.independent && current.count === "no" && next.count === "no",
    works: draft.works.map((w) => (w === current ? next : w)),
  };
}

export function insert(
  draft: Draft,
  key: Target,
  workKey: number,
  cell: Cell,
  reference?: string,
): Draft {
  if (!isWork(key))
    return {
      ...draft,
      notice: "custom",
      rules: { ...draft.rules, [key]: cell },
      omitted: draft.omitted.filter((k) => k !== key),
    };
  return updateWork(
    draft,
    workKey,
    key === "gross" ? { gross: cell, open: cell.origin?.kind === "open" } : { completion: cell },
    reference,
  );
}

/** Convert an explicitly selected million-rupee column without floating-point rounding. */
export function deskValue(field: Field, text: string) {
  const read = normalize(questions[field].task, text);
  if (!read) return null;
  if (field !== "millions") return read;
  const [whole, fraction = ""] = read.split(".");
  const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  return amount > 0n ? String(amount) : null;
}

function reference(record: keyof typeof records, target: Target) {
  if (isWork(target))
    return record === "molvan" ? String(target === "gross" ? baseAmount : filingYear) : null;
  return record === "molvan" ? null : tenderRules(record)[target].text;
}

/** The known notices describe requirements, and the prospectus reports
 * completed works. Don't let an estimate in a notice certify a work. */
export function handFields(source: Observation["source"]): readonly Field[] | null {
  if (source.sha256 !== records.molvan.sha256) return noticeFields(source);
  if (clipsMolvan(source)) return [];
  const fields = molvanFields(source);
  return fields.length ? fields : ["gross", "completion", "year", "millions"];
}

/** References constrain links after reading. They never enter a prompt. */
export function checkedReference(source: Observation["source"], field: Field) {
  const { citation, sha256 } = source;
  const { target } = questions[field];
  if (citation) return reference(citation.record, target);
  if (!handFields(source)?.includes(field)) return null;
  if ((field === "millions" || field === "year") && molvanFields(source).includes(field))
    return reference("molvan", target);
  if (!isWork(target)) {
    for (const key of ["january", "november"] as const)
      if (records[key].sha256 === sha256) return reference(key, target);
  }
  return null;
}

/** Keep the independent model verdict and the desk's link decision separate.
 * The latter compares values in the target units, including whole rupees. */
export function liveProposal(source: Observation["source"], field: Field, pair: Pair) {
  const { task, target } = questions[field];
  const assessment = assess(task, pair);
  const value = assessment.answer === null ? null : deskValue(field, assessment.answer);
  const checked = checkedReference(source, field);
  const matches = value === null || checked === null ? null : value === checked;
  const reason =
    assessment.status !== "accept"
      ? assessment.reason
      : value === null
        ? "invalid-value"
        : matches === false
          ? "reference-conflict"
          : "usable";
  return {
    assessment,
    proposal: { target, value, checked, matches, canUse: reason === "usable", reason },
  };
}

export function matchesSelection(row: Observation) {
  const { field, source } = row;
  const { citation, width, height, rotation, sha256, page, box } = source;
  if (!citation) return handFields(source)?.includes(field) ?? true;
  const original = records[citation.record];
  const area = original.regions[citation.region];
  if (
    !area ||
    original.sha256 !== sha256 ||
    page !== area.page ||
    rotation !== 0 ||
    !area.pageSize.every((value, i) => value === source.pageSize[i]) ||
    width !== area.frame[0] ||
    height !== area.frame[1] ||
    !area.boxes.at(-1)!.every((n, i) => n === box[i])
  )
    return false;
  const { task, question } = questions[field];
  return area.questions.some(([, t, q]) => t === task && q === question);
}

export function linkProblem(cell: Cell, target: Target, log: ReadonlyMap<number, Observation>) {
  const { origin, text } = cell;
  if (!origin || origin.kind === "manual") return null;
  const mismatch =
    "The linked value conflicts with the checked field. Verify the original or enter an unlinked assumption.";
  if (origin.kind === "published") return text === reference(origin.record, target) ? null : mismatch;
  const row = log.get(origin.ref);
  if (!row || questions[row.field].target !== target || !matchesSelection(row))
    return "Link a valid selection from the source log.";
  if (origin.kind === "open")
    return target === "gross" && text === ""
      ? null
      : "Only a blank gross value can be marked unreadable.";
  const expected = checkedReference(row.source, row.field);
  if (expected !== null && text !== expected) return mismatch;
  if (origin.kind === "patram") {
    const proposal = row.run && liveProposal(row.source, row.field, row.run.pair).proposal;
    if (!proposal?.canUse || proposal.value !== text)
      return "This link requires a matching, accepted Patram reading. Check the source log.";
  }
  return null;
}

type Answer = { input: DecisionInput | null; result: Decision };
function decline(reason: string): Answer {
  return { input: null, result: { status: "abstain", reason } };
}
const many = (value: string) => value.split(";").map((s) => s.trim());

/** An unchanged value still needs a link to the correct row. A reviewer may
 * replace a preset with a fresh reading from the original filing. */
export function fromMolvan(cell: Cell, target: Entry, log: ReadonlyMap<number, Observation>) {
  const { origin, text } = cell;
  if (!origin || origin.kind === "manual" || text !== reference("molvan", target)) return false;
  if (origin.kind === "published") return origin.record === "molvan";
  const row = log.get(origin.ref);
  return (
    !!row &&
    row.source.sha256 === records.molvan.sha256 &&
    checkedReference(row.source, row.field) === text &&
    !linkProblem(cell, target, log)
  );
}

export function publicWorkNote(
  work: Work,
  log: ReadonlyMap<number, Observation>,
  previouslyLinked: boolean,
) {
  const amount = !work.open && fromMolvan(work.gross, "gross", log);
  const completion = fromMolvan(work.completion, "completion", log);
  if (!work.basis && !amount && !completion)
    return previouslyLinked
      ? "Previously linked to Molvan. Neither current figure is sourced from that row."
      : "";
  const name = comparison("november").projects[0].id;
  const edits = [
    ...(work.sourceNames || work.reference === name ? [] : ["work name"]),
    ...(amount || (!work.basis && !work.open && !work.gross.text) ? [] : ["amount"]),
    ...(completion || (!work.basis && !work.completion.text) ? [] : ["completion"]),
    ...(work.count === "yes" ? [] : ["inclusion"]),
  ];
  return edits.length
    ? `Hypothetical changes to Molvan: ${edits.join(", ")}. The filing supports only fields still labelled as sourced from it.`
    : `Molvan Approach Road · Krishna Buildspace draft prospectus, PDF p. 238, row 4. ${amount ? "The reported value is used for comparison only." : "Only the completion year is linked."}`;
}
export function needsIndependence(d: Draft, format: ReportFormat = "clause-six/2") {
  const works = format === "clause-six/1" ? d.works : d.works.filter((w) => w.count !== "no");
  return (
    works.length > 1 ||
    works.some(
      (w) =>
        (!w.open && w.gross.text.includes(";")) ||
        w.completion.text.includes(";") ||
        w.count === "unclear",
    )
  );
}
export function decide(
  draft: Draft,
  observations: readonly Observation[] = [],
  format: ReportFormat = "clause-six/2",
): Answer {
  const { rules, works, convention } = draft;
  const excludedIds: string[] = [];
  const distinctAmount = amountSelections();
  const log = new Map(observations.map((o) => [o.id, o]));
  if (log.size !== observations.length)
    return decline("Duplicate source numbers. Check the source log.");
  for (const k of ruleKeys) {
    const problem = linkProblem(rules[k], k, log);
    if (problem) return decline(`${questions[k].title}: ${problem}`);
  }
  for (const [i, w] of works.entries()) {
    for (const key of ["gross", "completion"] as const) {
      const problem = linkProblem(w[key], key, log);
      if (problem) return decline(`Work ${i + 1} ${key}: ${problem}`);
    }
    // Retain and verify every link for audit. Only works which could count
    // reserve their amount pixels or require readings and reviewer checks.
    if (w.count === "no" && format === "clause-six/2") {
      excludedIds.push(`Work ${i + 1}`);
      continue;
    }
    const origin = w.gross.origin;
    // Historical basis survives for audit, even when a reviewer replaces
    // the work. Only an active link or original preset name reserves the row.
    const completion = w.completion.origin;
    const molvan =
      (w.basis === "molvan" && w.reference.trim() === comparison("november").projects[0].id) ||
      [origin, completion].some((o) => o?.kind === "published" && o.record === "molvan") ||
      (!!completion &&
        "ref" in completion &&
        molvanFields(log.get(completion.ref)!.source).includes("year"));
    const ref = origin && "ref" in origin ? origin.ref : undefined;
    const observation = ref === undefined ? undefined : log.get(ref);
    if (!distinctAmount(molvan, ref, observation))
      return decline(
        `Work ${i + 1}: this amount selection overlaps one already linked to another work. Select separate rows without shared pixels or remove the duplicate.`,
      );
  }
  const unconfirmed = sourceChecks(draft, observations, format).find((check) => !check.approved);
  if (unconfirmed) return decline(unconfirmed.reason);
  const asOf = dateFromText(rules.deadline.text);
  if (!asOf) return decline("Enter the bid submission date, including its four-digit year.");
  const years = normalize("years", rules.years.text);
  if (!years) return decline("Enter a lookback period between 1 and 100 years.");
  const rate = normalize("rate", rules.rate.text);
  if (rate === null)
    return decline("Enter a simple annual percentage from 0 to 100, with up to two decimals.");
  const alternatives = [];
  for (const [i, key] of amounts.entries()) {
    const present = rules[key].text.trim();
    if (draft.omitted.includes(key) && !present) continue;
    if (!present)
      return decline(`Enter the ${i + 1}-work minimum or confirm the notice omits that option.`);
    if (draft.omitted.includes(key))
      return decline(`Confirm whether the ${i + 1}-work option applies.`);
    const minimumRupees = rupees(rules[key].text);
    if (!minimumRupees) return decline(`Use positive whole rupees for the ${i + 1}-work minimum.`);
    alternatives.push({ count: i + 1, minimumRupees });
  }
  if (!alternatives.length) return decline("Enter a minimum value for at least one work-count option.");
  const projects: Project[] = [];
  for (const [index, w] of works.entries()) {
    const id = `Work ${index + 1}`;
    if (excludedIds.includes(id)) continue;
    const document = w.reference.trim();
    if (!document) return decline(`${id}: add the work name or document reference.`);
    const gross = many(w.gross.text).map(rupees);
    if (!w.open && gross.some((n) => !n))
      return decline(`${id}: enter a positive whole-rupee value or mark the amount unreadable.`);
    const year = normalize("year", w.completion.text);
    const dates = many(w.completion.text).map(dateFromText);
    if (!year && dates.some((d) => !d))
      return decline(`${id}: enter a valid completion date or the reported four-digit year.`);
    projects.push({
      id,
      document,
      certifiedGrossRupees: w.open ? "unreadable" : (gross as string[]),
      completionDates: year ? { year: Number(year) } : (dates as string[]),
      qualifies: w.count === "unclear" ? [true, false] : [w.count === "yes"],
    });
  }
  if (needsIndependence(draft, format) && !draft.independent)
    return decline("Confirm that the works are distinct and any readings can vary independently.");
  const input: DecisionInput = {
    tender: {
      asOf,
      lookbackYears: Number(years),
      annualUpliftPercent: Number(rate),
      alternatives,
      ...(convention === "both" ? {} : { partialYears: convention }),
    },
    projects,
    ...(excludedIds.length ? { excludedIds } : {}),
  };
  return { input, result: evaluate(input) };
}
