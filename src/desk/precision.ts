import { evaluate, type Decision, type DecisionInput } from "../domain/index.ts";
import { baseAmount, printedMillions } from "../records/case.ts";
import type { Draft } from "./draft.ts";
import type { Observation } from "./evidence.ts";
import { molvanFields } from "./amount-sources.ts";

// A 0.01 million interval is ₹10,000 wide. Half a step on either side is
// an illustrative change, not a claim about how a particular row was rounded.
const halfStep = 5000;
type Comparison = { input: DecisionInput | null; result: Decision };

// If the result is settled, monotonicity means only a reduction can undo
// a pass, and only an increase can undo a shortfall. Preserve all other
// evidence and the supplied convention(s).
function sensitivity({ input, result }: Comparison, index: number) {
  if (!input || result.status !== "accept") return null;
  const testRupees = String(baseAmount + (result.meets ? -halfStep : halfStep));
  const scenario = evaluate({
    ...input,
    projects: input.projects.map((p, i) =>
      index === i ? { ...p, certifiedGrossRupees: [testRupees] } : p,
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
) {
  return draft.works.flatMap(({ gross, open }, index) => {
    const { origin, text } = gross;
    if (open || text !== String(baseAmount) || !origin || origin.kind === "manual") return [];
    if (origin.kind === "published") {
      if (origin.record !== "molvan") return [];
    } else {
      const source = observations.find((o) => o.id === origin.ref)?.source;
      if (
        !source ||
        (source.citation?.record !== "molvan" && !molvanFields(source).includes("millions"))
      )
        return [];
    }
    return [
      {
        work: `Work ${index + 1}`,
        reference: "Krishna Buildspace draft prospectus · PDF p. 238, row 4",
        printedMillions,
        usedRupees: String(baseAmount),
        note: "The filing describes rounding to two decimals (PDF pp. 28–29). The exact rupees and treatment of half steps are unknown. The desk uses the printed figure and tests ±₹5,000 separately.",
        sensitivity: sensitivity(decision, index),
      },
    ];
  });
}
