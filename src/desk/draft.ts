import {
  evaluate,
  type Convention,
  type Decision,
  type DecisionInput,
  type Project,
} from "../domain/index.ts";
import { normalize, dateFromText, rupees, grossQuestion, type Task } from "../reading/protocol.ts";
import { barc, comparison, type Notice } from "../records/case.ts";
import records from "../records/sources.json" with { type: "json" };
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
};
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
  if (!draft.works.some((w) => w.key === workKey)) throw Error("Choose an existing work record");
  return {
    ...draft,
    independent: false,
    works: draft.works.map((w) => {
      if (w.key !== workKey) return w;
      return reviseWork(
        w,
        {
          [key]: cell,
          ...(key === "gross" ? { open: cell.origin?.kind === "open" } : {}),
        },
        reference,
      );
    }),
  };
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

type Answer = { input: DecisionInput | null; result: Decision };
function decline(reason: string): Answer {
  return { input: null, result: { status: "abstain", reason } };
}
const many = (value: string) => value.split(";").map((s) => s.trim());

/** Describe the crop in the unrotated page's coordinate system. Renaming a file,
 * turning a page or reading the same selection again cannot create a second work. */
function region({ sha256, page, pageSize, rotation, box }: Observation["source"]) {
  let [width, height] = pageSize;
  let [l, t, r, b] = box;
  for (let degrees = rotation; degrees > 0; degrees -= 90) {
    [l, t, r, b] = [t, width - r, b, width - l];
    [width, height] = [height, width];
  }
  return [sha256, page, l, t, r, b].join(":");
}

export function publicEdits(work: Work) {
  if (!work.basis) return [];
  const name = comparison("november").projects[0].id;
  return [
    ...(work.reference === name ? [] : ["work name"]),
    ...(work.gross.origin?.kind === "published" ? [] : ["amount"]),
    ...(work.completion.origin?.kind === "published" ? [] : ["completion"]),
    ...(work.count === "yes" ? [] : ["inclusion"]),
  ];
}

export function publicWorkNote(work: Work) {
  if (!work.basis) return "";
  const edits = publicEdits(work);
  return edits.length
    ? `Hypothetical changes to Molvan: ${edits.join(", ")}. The filing supports only fields still labelled as sourced from it.`
    : "Molvan Approach Road · Krishna Buildspace draft prospectus, PDF p. 238, row 4. The reported value is used for comparison only.";
}
export function needsIndependence(d: Draft) {
  return (
    d.works.length > 1 ||
    d.works.some(
      (w) =>
        (!w.open && w.gross.text.includes(";")) ||
        w.completion.text.includes(";") ||
        w.count === "unclear",
    )
  );
}
export function decide(draft: Draft, observations?: readonly Observation[]): Answer {
  const { rules, works, convention } = draft;
  const grossSources = new Set<string>();
  const log = new Map(observations?.map((o) => [o.id, o]));
  for (const [i, w] of works.entries()) {
    const origin = w.gross.origin;
    const ids = new Set<string>();
    // The published comparison and the verified PDF shortcut refer to the
    // same value rectangle. A hypothetical edit cannot create a second work.
    if (w.basis === "molvan" || (origin?.kind === "published" && origin.record === "molvan")) {
      const {
        sha256,
        regions: [area],
      } = records.molvan;
      ids.add([sha256, area.page, ...area.boxes.at(-1)!].join(":"));
    }
    if (origin && "ref" in origin) {
      const observation = log.get(origin.ref);
      if (observations && (!observation || questions[observation.field].target !== "gross"))
        return decline(`Work ${i + 1}: link a valid amount selection.`);
      ids.add(observation ? region(observation.source) : `source:${origin.ref}`);
      if (observation?.run?.rgbSha256) ids.add(`rgb:${observation.run.rgbSha256}`);
    }
    if ([...ids].some((id) => grossSources.has(id)))
      return decline(
        `Work ${i + 1}: this amount selection is already linked to another work. Use separate evidence or remove the duplicate.`,
      );
    for (const id of ids) grossSources.add(id);
  }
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
  if (needsIndependence(draft) && !draft.independent)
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
  };
  return { input, result: evaluate(input) };
}
