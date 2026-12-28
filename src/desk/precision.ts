import { evaluate, type Decision, type DecisionInput } from "../domain/index.ts";
import { baseAmount, printedMillions } from "../records/case.ts";
import { fromMolvan, type Draft, type ReportFormat } from "./draft.ts";
import type { Observation } from "./evidence.ts";

// A 0.01 million interval is ₹10,000 wide. Half a step on either side is
// an illustrative change, not a claim about how a particular row was rounded.
const halfStep = 5000;
type Comparison = { input: DecisionInput | null; result: Decision };

/** Custom sources have no registered rounding policy. Derive the warning
 * from current links so old report downloads retain their original bytes. */
export function customMillions(draft: Draft, observations: readonly Observation[]) {
  const log = new Map(observations.map((o) => [o.id, o]));
  return draft.works.flatMap(({ gross, open, count }, index) => {
    const { origin } = gross;
    if (count === "no" || open || !origin || !("ref" in origin)) return [];
    if (log.get(origin.ref)?.field !== "millions" || fromMolvan(gross, "gross", log)) return [];
    return [{ work: `Work ${index + 1}`, usedRupees: gross.text }];
  });
}

// If the result is settled, monotonicity means only a reduction can undo
// a pass, and only an increase can undo a shortfall. Preserve all other
// evidence and the supplied convention(s).
function sensitivity({ input, result }: Comparison, work: string) {
  if (!input || result.status !== "accept") return null;
  const testRupees = String(baseAmount + (result.meets ? -halfStep : halfStep));
  const scenario = evaluate({
    ...input,
    projects: input.projects.map((p) =>
      p.id === work ? { ...p, certifiedGrossRupees: [testRupees] } : p,
    ),
  });
  return {
    testRupees,
    status: scenario.status,
    meets: scenario.status === "accept" ? scenario.meets : null,
    canChange:
      scenario.status === "abstain"
        ? null
        : scenario.status === "review" || scenario.meets !== result.meets,
  };
}

export function precisionChecks(
  draft: Draft,
  observations: readonly Observation[],
  decision: Comparison,
  format: ReportFormat = "clause-six/2",
) {
  const log = new Map(observations.map((o) => [o.id, o]));
  return draft.works.flatMap(({ gross, open, count }, index) => {
    if (count === "no" && format === "clause-six/2") return [];
    if (open || !fromMolvan(gross, "gross", log)) return [];
    const work = `Work ${index + 1}`;
    return [
      {
        work,
        reference: "Krishna Buildspace draft prospectus · PDF p. 238, row 4",
        printedMillions,
        usedRupees: String(baseAmount),
        note: "The filing describes rounding to two decimals (PDF pp. 28–29). The exact rupees and treatment of half steps are unknown. The desk uses the printed figure and tests ±₹5,000 separately.",
        sensitivity: sensitivity(decision, work),
      },
    ];
  });
}
