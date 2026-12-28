import { evaluate, type Project, type Tender } from "../src/domain/index.ts";
import { assess, minMargin, type Assessment } from "../src/reading/protocol.ts";
import type { RecordRow } from "./infer.ts";

export type Label = {
  id: string;
  answer: string;
  group: string;
  sourceId?: string;
  variant?: string;
  occluded?: boolean;
  date?: string;
  transformation?: string;
};
export type Trial = RecordRow & { label: Label };
// A comparison can also pair the first responses on two different crops. It
// has no single image or prompt-pair hash and cannot be saved as an inference.
export type FieldTrial = Pick<Trial, "id" | "label" | "reads" | "task">;
type Selection = Pick<Assessment, "status"> & { wrong: boolean; unsupported: boolean };
export type Rule = "direct" | number;
export const grid: Rule[] = ["direct", 0, 1, 2, 3, 4, 5];
function ratio(top: number, bottom: number) {
  return bottom ? Math.round((top / bottom) * 1e6) / 1e6 : null;
}
export function metrics(items: Selection[]) {
  const total = items.length;
  const accepted = items.filter((i) => i.status === "accept");
  const wrong = accepted.filter((i) => i.wrong).length;
  const unsupported = accepted.filter((i) => i.unsupported).length;
  const errors = accepted.filter((i) => i.wrong || i.unsupported).length;
  const review = items.filter((i) => i.status === "review").length;
  const abstain = total - review - accepted.length;
  return {
    total,
    accepted: accepted.length,
    wrong,
    unsupported,
    errors,
    review,
    abstain,
    numericalAccuracy: ratio(accepted.length - wrong, accepted.length),
    accuracy: ratio(accepted.length - errors, accepted.length),
    coverage: ratio(accepted.length, total),
    reviewShare: ratio(review, total),
    manualShare: ratio(review + abstain, total),
  };
}
export function field(trial: FieldTrial, gate: Rule) {
  const verdict = assess(trial.task, trial.reads, gate);
  return {
    ...verdict,
    wrong: verdict.status === "accept" && verdict.answer !== trial.label.answer,
    unsupported: verdict.status === "accept" && trial.label.occluded === true,
  };
}

function requestSeconds(items: FieldTrial[], gate: Rule) {
  const seconds = items.reduce(
    (s, t) => s + t.reads[0].seconds + (gate === "direct" ? 0 : t.reads[1].seconds),
    0,
  );
  return Math.round(seconds * 1000) / 1000;
}

export function sweep(items: FieldTrial[]) {
  return grid.map((gate) => {
    const records = items.map((t) => field(t, gate));
    const failures = items
      .filter((_, i) => records[i].wrong || records[i].unsupported)
      .map((t) => t.id);
    return { gate, ...metrics(records), failures, seconds: requestSeconds(items, gate) };
  });
}

/** The planned control ranks by minimum token gap (MATCHED.md). The optional
 * mean log probability is a retrospective sensitivity check. Both use only
 * valid first answers, preserving input order on ties. */
type Ranking = "minimumGap" | "meanLogprob";
export function rankFirstAnswers(items: FieldTrial[], ranking: Ranking) {
  function score({ reads: [first] }: FieldTrial) {
    if (ranking === "minimumGap") return first.margin!;
    return first.logprobs.reduce((sum, p) => sum + p, 0) / first.tokens;
  }
  return items
    .filter((t) => assess(t.task, t.reads, "direct").status === "accept")
    .sort((a, b) => score(b) - score(a));
}

export function equalBudget(items: FieldTrial[], ranking: Ranking = "minimumGap") {
  const ranked = rankFirstAnswers(items, ranking);
  const firstErrors = ranked.map((t) => {
    const v = field(t, "direct");
    return v.wrong || v.unsupported ? t.id : null;
  });
  const allErrors = firstErrors.filter(Boolean).length;
  return sweep(items)
    .filter((row) => row.gate !== "direct")
    .map(({ gate, accepted, errors }) => {
      if (accepted > ranked.length) throw Error("Automatic count exceeds valid first answers");
      const failures = firstErrors.slice(0, accepted).filter((id): id is string => id !== null);
      return {
        gate,
        accepted,
        errors,
        rankedErrors: failures.length,
        rankedAccuracy: ratio(accepted - failures.length, accepted),
        randomErrors: accepted ? ratio(allErrors * accepted, ranked.length) : 0,
        failures,
      };
    });
}

/** Compare the two supplied rectangles on each certificate. Neither run is
 * conditional on the other. Across rectangles use only the first prompt. */
export function dateViews(rows: Trial[]) {
  const context: Trial[] = [],
    detail: Trial[] = [];
  const across: FieldTrial[] = [];
  for (const [id, [a, b, ...rest]] of Map.groupBy(rows, (t) => t.label.group)) {
    if (
      !a ||
      !b ||
      rest.length ||
      a.task !== "date" ||
      b.task !== "date" ||
      a.label.variant !== "context" ||
      b.label.variant !== "detail" ||
      a.sha256 === b.sha256 ||
      a.promptHash !== b.promptHash ||
      a.label.answer !== b.label.answer
    )
      throw Error(`Missing or mismatched date selections for ${id}`);
    context.push(a);
    detail.push(b);
    across.push({
      id,
      task: "date",
      label: { id, group: id, sourceId: a.label.sourceId, answer: a.label.answer },
      reads: [a.reads[0], b.reads[0]],
    });
  }
  const changes = grid.map((gate) => {
    const gained: string[] = [],
      lost: string[] = [];
    for (const [i, t] of context.entries()) {
      const correct = (r: Trial) => field(r, gate).answer === r.label.answer;
      const before = correct(t),
        after = correct(detail[i]);
      if (before !== after) (after ? gained : lost).push(t.label.group);
    }
    return { gate, gained, lost };
  });
  return { context, detail, across, changes };
}

export function factPairs(rows: Trial[]) {
  const groups = Map.groupBy(rows, (t) => t.label.group);
  const same: Trial[][] = [],
    opposite: Trial[][] = [];
  for (const pair of groups.values()) {
    if (pair.length !== 2) throw Error("Incomplete VTabFact pair");
    (pair[0].label.answer === pair[1].label.answer ? same : opposite).push(pair);
  }
  return grid.map((gate) => {
    const count = (pairs: Trial[][]) => ({
      total: pairs.length,
      bothAccepted: pairs.filter((p) => p.every((t) => field(t, gate).status === "accept")).length,
      bothCorrect: pairs.filter((p) => p.every((t) => field(t, gate).answer === t.label.answer)).length,
    });
    return { gate, same: count(same), opposite: count(opposite) };
  });
}

/** Post-run sampling diagnostic. The reader receives neither dataset IDs
 * nor the other claim. This shortcut only uses position in the source order. */
export function claimOrder(rows: Trial[]) {
  const pairs = Array.from(Map.groupBy(rows, (t) => t.label.group).values());
  if (pairs.some((p) => p.length !== 2 || p.some((t) => !/^[01]$/.test(t.label.answer))))
    throw Error("Invalid VTabFact pair");
  const opposite = pairs.filter(([a, b]) => a.label.answer !== b.label.answer);
  return {
    opposite: opposite.length,
    trueFirst: opposite.filter(([a]) => a.label.answer === "1").length,
    positionCorrect: pairs.reduce(
      (n, [a, b]) => n + Number(a.label.answer === "1") + Number(b.label.answer === "0"),
      0,
    ),
    truth: {
      true: sweep(rows.filter((t) => t.label.answer === "1")),
      false: sweep(rows.filter((t) => t.label.answer === "0")),
    },
  };
}

/** Both questions have to clear their gates. An abstention in either cell
 * leaves the row incomplete. All declined rows form part of manual load. */
export function filingPairs(rows: Trial[]) {
  const groups = [...Map.groupBy(rows, (t) => t.label.group).values()];
  if (
    groups.some(
      ([a, b, ...rest]) =>
        !a || !b || rest.length || a.task !== "decimal" || b.task !== "year" || a.sha256 !== b.sha256,
    )
  )
    throw Error("Missing or mismatched filing pair");
  return grid.map((gate) => {
    const outcomes = groups.map(([a, b]) => {
      const x = field(a, gate),
        y = field(b, gate);
      const status =
        x.status === "abstain" || y.status === "abstain"
          ? "abstain"
          : x.status === "review" || y.status === "review"
            ? "review"
            : "accept";
      return { status, wrong: x.wrong || y.wrong, unsupported: false } as Selection;
    });
    return {
      gate,
      ...metrics(outcomes),
      failures: groups
        .filter((_, i) => outcomes[i].status === "accept" && outcomes[i].wrong)
        .map(([a]) => a.label.group),
      // Charge image preparation once per row, to the amount read first.
      seconds: requestSeconds(rows, gate),
    };
  });
}

const tender: Tender = {
  asOf: "2026-01-31",
  lookbackYears: 7,
  annualUpliftPercent: 7,
  alternatives: [
    { count: 1, minimumRupees: 4800000 },
    { count: 2, minimumRupees: 3600000 },
    { count: 3, minimumRupees: 2400000 },
  ],
};
// Independent reference: all completion dates are exact anniversaries, so integer paise suffice.
export function truth(items: Trial[], erased?: number) {
  const paise = items
    .map((t) => {
      if (!t.label.date?.endsWith("-01-31")) throw Error("Expected a January anniversary");
      const amount =
        t.id === "work-05-stress" && erased !== undefined ? erased : Number(t.label.answer);
      return amount * (100 + 7 * (2026 - Number(t.label.date.slice(0, 4))));
    })
    .sort((a, b) => b - a);
  return (paise[0] ?? 0) >= 480000000 || (paise[1] ?? 0) >= 360000000 || (paise[2] ?? 0) >= 240000000;
}

// Only the scorer can reveal the value of a declined cell. It carries no answer into
// a decision until the review policy has explicitly selected that work.
function run(items: Trial[], gate: Rule, targeted: boolean) {
  const readings = items.map((t) => field(t, gate));
  const proposals: Project[] = items.map((t, i) => ({
    id: t.id,
    document: t.id,
    completionDates: [t.label.date!],
    certifiedGrossRupees: readings[i].answer ? [readings[i].answer!] : "unreadable",
  }));
  function state(mask: number, reverse = false) {
    const projects = proposals.map((p, i) => ({
      ...p,
      id: reverse ? proposals[items.length - 1 - i].id : p.id,
      ...(mask & (1 << i) ? { certifiedGrossRupees: [items[i].label.answer] } : {}),
    }));
    const result = evaluate({ tender, projects });
    if (result.status === "abstain") throw Error(`Unexpected decision abstention: ${result.reason}`);
    return result;
  }
  const unresolved = proposals
    .map((p, i) => (p.certifiedGrossRupees === "unreadable" ? i : -1))
    .filter((i) => i >= 0);
  const expected = truth(items);
  // The completely obscured amount admits multiple pixel-identical originals. The partially
  // obscured last three digits of work 01 all put it above the single-work cutoff.
  const unsupported = truth(items, 1000000) !== truth(items, 5000000);
  const auto = state(0);
  const accepted = auto.status === "accept" && (targeted || !unresolved.length);
  const checked: string[] = [];
  let mask = 0;
  function reveal(index: number) {
    if (!unresolved.includes(index) || mask & (1 << index)) throw Error("Invalid simulated inspection");
    checked.push(items[index].id);
    mask |= 1 << index;
  }
  if (!targeted) unresolved.forEach(reveal);
  let end = state(mask);
  while (end.status === "review") {
    const target = end.check.id;
    reveal(items.findIndex((t) => t.id === target));
    end = state(mask);
  }
  // Exact average over uniformly random orders, stopping as soon as invariant.
  function randomCost(known: number): number {
    if (state(known).status === "accept") return 0;
    const rest = unresolved.filter((i) => !(known & (1 << i)));
    if (!rest.length) throw Error("No field can resolve this decision");
    return 1 + rest.reduce((s, i) => s + randomCost(known | (1 << i)), 0) / rest.length;
  }
  // Exact sensitivity to the lexical tie break. Only IDs change; documents,
  // amounts, completion dates and grouping stay attached to their original work.
  function reverseCost(known = 0): number {
    const result = state(known, true);
    if (result.status === "accept") return 0;
    const index = items.length - 1 - proposals.findIndex((p) => p.id === result.check.id);
    if (!unresolved.includes(index) || known & (1 << index)) throw Error("Invalid reverse inspection");
    return 1 + reverseCost(known | (1 << index));
  }
  return {
    status: accepted ? ("accept" as const) : ("review" as const),
    wrong: accepted && auto.meets !== expected,
    unsupported: accepted && unsupported,
    id: items.map((t) => t.id).join("+"),
    observed: accepted ? auto.meets : null,
    expected,
    checked,
    afterMatches: end.meets === expected,
    afterSupportedCorrect:
      end.meets === expected && (!unsupported || checked.includes("work-05-stress")),
    allCost: unresolved.length,
    random: targeted ? randomCost(0) : null,
    reversed: targeted ? reverseCost() : null,
  };
}

function packs(rows: Trial[]) {
  const cases: Trial[][] = [];
  for (const batch of Map.groupBy(rows, (t) => t.label.variant).values()) {
    if (batch.length !== 8 || new Set(batch.map((t) => t.label.group)).size !== 8)
      throw Error("Expected eight works in every condition");
    for (let mask = 1; mask < 256; mask++) {
      const items = batch.filter((_, i) => mask & (1 << i));
      if (items.length <= 3) cases.push(items);
    }
  }
  if (cases.length !== 368) throw Error("Incomplete decision matrix");
  return cases;
}
export function decisionStudy(rows: Trial[]) {
  const cases = packs(rows);
  return [
    { gate: "direct" as const, targeted: false },
    { gate: 0, targeted: false },
    { gate: minMargin, targeted: false },
    { gate: minMargin, targeted: true },
    // Retrospective follow-up, evaluated on the same eight works. See FOLLOWUP.md.
    { gate: 0, targeted: true },
  ].map(({ gate, targeted }) => {
    const outcomes = cases.map((items) => run(items, gate, targeted));
    return {
      gate,
      targeted,
      ...metrics(outcomes),
      checks: outcomes.reduce((s, r) => s + r.checked.length, 0),
      checkAll: outcomes.reduce((s, r) => s + r.allCost, 0),
      randomChecks: targeted ? Number(outcomes.reduce((s, r) => s + r.random!, 0).toFixed(3)) : null,
      reversedChecks: targeted ? outcomes.reduce((s, r) => s + r.reversed!, 0) : null,
      afterMatches: outcomes.filter((r) => r.afterMatches).length,
      afterSupportedCorrect: outcomes.filter((r) => r.afterSupportedCorrect).length,
      failures: outcomes.filter((r) => r.wrong || r.unsupported).map((r) => r.id),
    };
  });
}
