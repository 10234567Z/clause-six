import { ArrowUpRight } from "lucide-react";
import { repository } from "@/site";
import { prettySeconds } from "@/ui/format";
import type { analyze, Summary } from "../../../scripts/analysis";
import type { metrics, Rule } from "../../../scripts/scoring";
import { percent, rule } from "./catalog";
import s from "./evaluation.module.css";

type Report = ReturnType<typeof analyze>;
type Row = ReturnType<typeof metrics> & { gate: Rule };
const conditions: Record<string, string> = {
  clean: "Clean",
  copy: "Copy",
  blur: "Blur",
  stress: "Interference",
};

function Breakdown({ rows, caption }: { rows: [string, Row][]; caption: string }) {
  return (
    <div className={s.scroll} role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption className="sr">{caption}</caption>
        <thead>
          <tr>
            {["Selection", "Rule", "Accepted", "Errors", "Accuracy", "Review", "Abstain", "Manual"].map(
              (t) => (
                <th scope="col" key={t}>
                  {t}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, row]) => (
            <tr key={`${name}-${row.gate}`}>
              <th scope="row">{name}</th>
              <td>{rule(row.gate)}</td>
              <td>
                {row.accepted} / {row.total}
              </td>
              <td>{row.errors}</td>
              <td>{percent(row.accuracy)}</td>
              <td>{row.review}</td>
              <td>{row.abstain}</td>
              <td>{percent(row.manualShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function facets(
  groups: Record<string, Summary["scores"]>,
  titles: Record<string, string>,
  threshold: number,
) {
  return Object.entries(titles).flatMap(([id, title]) =>
    groups[id]
      .filter((row) => row.gate === "direct" || row.gate === threshold)
      .map((row): [string, Row] => [title, row]),
  );
}

function Clipping({ report }: { report: Report }) {
  const { tables, extra } = report;
  if (!extra.dateChanges) return null;
  const [direct, , , fixed] = extra.dateChanges;
  return (
    <details>
      <summary>How much does the crop matter? · Goa</summary>
      <p>
        We read all 40 completion records from one Goa electricity works bundle. For each, a person
        supplied a paragraph and a point on the date for a close-up. The close-up shifts or shrinks to
        fit the paragraph. This extra location information can help, but the heading can disappear. Both
        views use the same original scan. Neither tests automatic page search.
      </p>
      <Breakdown
        caption="Actual completion dates on the same certificates"
        rows={[
          ...facets(
            {
              context: tables.dateContext!.scores,
              detail: tables.dateDetail!.scores,
              across: tables.dateAcross!.scores,
            },
            { context: "Paragraph", detail: "Close-up", across: "Both views" },
            2,
          ).filter(([name, row]) => name !== "Both views" || row.gate !== "direct"),
        ]}
      />
      <p>
        Moving to the close-up gained {direct.gained.length} correct direct answers and lost{" "}
        {direct.lost.length} on the same records. With agreement and gap 2, it gained{" "}
        {fixed.gained.length} and lost {fixed.lost.length}. Both views together use the first prompt on
        each. This comparison needs two image passes. Its direct baseline is the paragraph alone.
      </p>
      <p>
        The reference is what was printed. The order dates on pages 17 and 18 differ from the associated
        register. On page 24 the finish precedes an order reference. A transcription alone cannot
        resolve those conflicts.
      </p>
      <a href={`${repository}/tree/main/evaluation/dates`} className="textlink">
        Certificate pages and reference dates <ArrowUpRight size={16} />
      </a>
    </details>
  );
}

export function Groups({ report }: { report: Report }) {
  const { extra, tables } = report;
  const first = tables.fact?.scores[0];
  return (
    <section className={s.groups} id="samples" aria-labelledby="groups-heading">
      <p className="kicker">Closer comparisons</p>
      <h2 id="groups-heading">Behind the averages.</h2>
      <p>
        Related questions can fail together. Keep each sample separate. Accuracy uses accepted answers
        only.
      </p>
      <Clipping report={report} />
      {extra.filingPairs && (
        <details>
          <summary>Does the reader get both cells right? · Filing</summary>
          <p>
            Take the completed value in ₹ million and completion year together. A row is accepted only
            if both cells pass. It is wrong if either accepted cell is wrong. We supplied the headings
            and two cells for every other numbered completed work on pages 238–240 of the filing. Same
            issuer and layout throughout; Molvan excluded.
          </p>
          <Breakdown
            caption="Joint filing row results"
            rows={extra.filingPairs.map((row) => ["Both fields", row])}
          />
          <p>
            The first prompt already read both fields correctly on all {extra.filingPairs[0].total}{" "}
            rows. The second prompt added{" "}
            {prettySeconds(extra.filingPairs[1].seconds - extra.filingPairs[0].seconds)} of model time
            with no gain here ({prettySeconds(extra.filingPairs[0].seconds)} to{" "}
            {prettySeconds(extra.filingPairs[1].seconds)}). The amount is read first and the year reuses
            that image context. Only four different years appear.
          </p>
          <a className="textlink" href={`${repository}/tree/main/evaluation/filing`}>
            Inspect the 22 rows <ArrowUpRight size={16} />
          </a>
        </details>
      )}
      {extra.pairs && extra.claims && first && (
        <details>
          <summary>Two claims about the same table · VTabFact</summary>
          <p>
            We kept both statements on each of the 26 repeated tables. Always giving the same answer
            cannot solve both claims when their truth labels differ.
          </p>
          <div className={s.scroll} tabIndex={0} role="region" aria-label="Paired claims">
            <table>
              <caption className="sr">
                Number of tables with both claims accepted and both correct
              </caption>
              <thead>
                <tr>
                  {["Rule", "Labels", "Tables", "Both accepted", "Both correct"].map((t) => (
                    <th key={t} scope="col">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {extra.pairs.flatMap(({ gate, same, opposite }) =>
                  [same, opposite].map((p, i) => (
                    <tr key={`${gate}-${i}`}>
                      <th scope="row">{rule(gate)}</th>
                      <td>{i ? "Opposite" : "Same"}</td>
                      <td>{p.total}</td>
                      <td>{p.bothAccepted}</td>
                      <td>{p.bothCorrect}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <p>
            <strong>Order matters in this sample.</strong> In {extra.claims.trueFirst} of{" "}
            {extra.claims.opposite} opposite pairs the true claim comes first. Guessing true then false
            would score {extra.claims.positionCorrect} of {first.total} without looking at the table.
            The first prompt got {first.accepted - first.errors} right. We found this pattern after the
            run. Patram never sees the IDs or the other claim.
          </p>
          <Breakdown
            caption="Claim coverage by reference label"
            rows={facets(extra.claims.truth, { true: "True", false: "False" }, 2)}
          />
          <p>
            Gap 2 accepted no false claims, so its accuracy on that group is unknown. Agreement alone
            accepted {extra.claims.truth.false[1].errors} false claims as true. The other task covers
            short integer answers on 20 separate tables. We retained the original references.
          </p>
          <a className="textlink" href={`${repository}/tree/main/evaluation/public`}>
            TableVQA-Bench selection <ArrowUpRight size={16} />
          </a>
        </details>
      )}
      {extra.chartGroups && (
        <details>
          <summary>Finding a year or a quantity · ChartQA</summary>
          <p>
            Selected 28 out of 2,500 test questions with visibly supported integer answers, one per
            chart. Score in the units on the chart. These exact-match results apply to this selection
            only. All ten year questions are human-written. Sixteen of the eighteen quantity questions
            are augmented, so the comparison also mixes question sources.
          </p>
          <Breakdown
            caption="Chart question types"
            rows={facets(extra.chartGroups, { year: "Year", quantity: "Quantity" }, 2)}
          />
          <p>
            Both prompts gave the same wrong year on {extra.chartGroups.year[1].errors} of the{" "}
            {extra.chartGroups.year[1].accepted} years accepted by agreement. Each missed by one year.
            One abstention also cost a correct reading: both prompts returned <code>41 856</code> for
            41856. The integer parser rejects a space between digits.
          </p>
          <a className="textlink" href={`${repository}/tree/main/evaluation/chart`}>
            ChartQA selection <ArrowUpRight size={16} />
          </a>
        </details>
      )}
      <details>
        <summary>Clean, copied, blurred or damaged · Synthetic works</summary>
        <p>
          The original test uses the same eight works in four conditions. Some damaged images include
          handwriting over digits, a stamp or an instruction to give another answer. Two have proven
          information loss. The original layouts give the gross amount larger type than competing
          figures. Four of eight also shade its row.
        </p>
        <Breakdown
          caption="Original synthetic set by condition"
          rows={facets(extra.conditions!, conditions, 0)}
        />
        {extra.holdoutConditions && (
          <>
            <p>
              In the follow-up each of 32 new works appears once, without special emphasis on the
              requested amount. Half emphasize the contract sum. Differences between conditions can
              reflect the particular work as well as the damage. The final two groups split these same
              32 images by whether the target was erased.
            </p>
            <Breakdown
              caption="New synthetic works by condition and visibility"
              rows={[
                ...facets(extra.holdoutConditions, conditions, 0),
                ...facets(
                  { visible: extra.holdoutVisible!, erased: extra.holdoutErased! },
                  { visible: "Visible", erased: "Erased" },
                  0,
                ),
              ]}
            />
            <p>
              <strong>One error each, on different works.</strong> Agreement accepted a stamped
              ₹34,72,156 as ₹34,72,456. At the same 24 accepts, ranking the first prompt missed a clean
              amount: it kept an extra digit. The two selections overlapped on 21 works. Neither method
              accepted an erased value.
            </p>
            <a
              className="textlink"
              href={`${repository}/tree/main/evaluation/holdout#results-on-the-fixed-rule`}
            >
              Both errors and the two erasures <ArrowUpRight size={16} />
            </a>
          </>
        )}
        <p>
          For an erased field the generator can produce byte-identical images from different underlying
          amounts. Any automatic answer to that field counts as unsupported, even a lucky match.
        </p>
        <a className="textlink" href={`${repository}/tree/main/evaluation/stress`}>
          Stress design and labels <ArrowUpRight size={16} />
        </a>
      </details>
    </section>
  );
}
