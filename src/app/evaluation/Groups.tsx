import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ArrowUpRight } from "lucide-react";
import { assess, fieldGap } from "@/reading/protocol";
import { repository } from "@/site";
import { prettySeconds } from "@/ui/format";
import type { analyze, Summary } from "../../../scripts/analysis";
import type { RecordRow } from "../../../scripts/infer";
import { grid, type metrics, type Rule } from "../../../scripts/scoring";
import { publishedRows, traceLocations } from "../../../scripts/traces";
import { dateLabels } from "../../../scripts/trials";
import { catalog, order, percent, rule } from "./catalog";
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

const predictions = "evidence/dates/predictions.jsonl";

export function pairedRows(
  context: Summary["scores"],
  detail: Summary["scores"],
  changes: NonNullable<Report["extra"]["dateChanges"]>,
  rows: RecordRow[],
  archive: string,
) {
  const labels = dateLabels();
  const lines = traceLocations(archive);
  assert.equal(lines.length, labels.length);
  assert.deepEqual(
    rows.map((row) => row.id),
    labels.map((label) => label.id),
  );
  for (const series of [context, detail, changes]) {
    assert.deepEqual(
      series.map(({ gate }) => gate),
      grid,
    );
  }

  return changes.map(({ gate, gained, lost }, index) => {
    const before = context[index];
    const after = detail[index];
    const total = labels.length / 2;
    assert.equal(before.total, total);
    assert.equal(after.total, total);
    const net = gained.length - lost.length;
    assert.equal(net, after.accepted - after.errors - (before.accepted - before.errors));
    assert.equal(new Set([...gained, ...lost]).size, gained.length + lost.length);

    function outcome(i: number) {
      const { status, answer } = assess("date", rows[i].reads, gate);
      if (status !== "accept") return status;
      return answer === labels[i].answer ? "correct" : "error";
    }
    const transitions = labels.flatMap(({ group: id, variant }, i) => {
      if (variant !== "context") return [];
      const from = outcome(i);
      const to = outcome(i + 1);
      if ((from === "correct") === (to === "correct")) return [];
      return [{ id, from, to, contextLine: lines[i], detailLine: lines[i + 1] }];
    });
    // Check identities and manifest order independently, including offsetting changes.
    assert.deepEqual(
      transitions.filter((t) => t.to === "correct").map((t) => t.id),
      gained,
    );
    assert.deepEqual(
      transitions.filter((t) => t.from === "correct").map((t) => t.id),
      lost,
    );
    return { gate, before, after, gained, lost, net, transitions };
  });
}

function Clipping({ report }: { report: Report }) {
  const { tables, extra } = report;
  if (!extra.dateChanges) {
    assert(!tables.dateContext && !tables.dateDetail && !tables.dateAcross);
    return null;
  }
  const bytes = readFileSync(predictions);
  const comparisons = pairedRows(
    tables.dateContext!.scores,
    tables.dateDetail!.scores,
    extra.dateChanges,
    publishedRows("dates", bytes),
    bytes.toString("utf8"),
  );
  return <CropComparison comparisons={comparisons} />;
}

export function CropComparison({ comparisons }: { comparisons: ReturnType<typeof pairedRows> }) {
  const deskRule = fieldGap("date");
  const current = comparisons.find(({ gate }) => gate === deskRule)!;
  return (
    <details>
      <summary>How much does the crop matter? · Goa</summary>
      <p>
        We compared two views of each of 40 completion records from one Goa electricity works bundle. A
        person selected a paragraph (context) and marked the date for a close-up (detail) on the same
        scan. The close-up gives an extra location clue but can lose the heading. The test starts after
        selection and excludes page search.
      </p>
      <p>
        <strong>The paragraph kept more dates.</strong> At the desk cutoff the paragraph accepted{" "}
        {current.before.accepted} dates and the close-up accepted {current.after.accepted}. The close-up
        gained {current.gained.length} correct automatic answers and lost {current.lost.length}. Both
        views sent page 30 for review, for different reasons.
      </p>
      <p>
        On page 30 the <a href="#answer/dateContext/direct/goa-30-context">first paragraph answer</a>{" "}
        matched the inspection date, 25 July 2024. The printed completion date was 20 May. On the{" "}
        <a href="#answer/dateDetail/2/goa-30-detail">close-up</a> both prompts got it right but fell
        below the cutoff. Compare the <a href="#answer/dateAcross/2/goa-30">two first answers</a> with
        the original scan.
      </p>
      <noscript>
        <p>
          The interactive answer links require JavaScript. Read the{" "}
          <a href={`${repository}/blob/main/${predictions}#L57-L58`}>four page 30 responses</a> or open
          any rule’s changes below.
        </p>
      </noscript>
      <p>
        Each rule runs separately on each view. Direct uses the first prompt. Agreement requires both
        prompts to agree on the same crop. Gap rules also require every answer token to meet the
        threshold. The desk uses {rule(deskRule)} for full dates. Model time sums requests on that view.
        It excludes the time a person spent selecting the crops.
      </p>
      <p>
        A <strong>gain</strong> means only the close-up gave a correct automatic answer. A{" "}
        <strong>loss</strong> means only the paragraph did. The other view could be wrong, go to review
        or abstain. Net is gains minus losses. Open a rule’s changes for the paired raw responses.
      </p>
      <div className={s.crops}>
        {comparisons.map(({ gate, before, after, gained, lost, net, transitions }) => (
          <div key={gate}>
            <h3>
              {rule(gate)}
              {gate === deskRule && " · desk rule"}
            </h3>
            <table>
              <caption className="sr">
                {rule(gate)} on the same {before.total} records
              </caption>
              <thead>
                <tr>
                  <th scope="col">View</th>
                  <th scope="col">Paragraph</th>
                  <th scope="col">Close-up</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Accepted", before.accepted, after.accepted],
                  ["Errors", before.errors, after.errors],
                  ["Correct", before.accepted - before.errors, after.accepted - after.errors],
                  ["Accuracy", percent(before.accuracy), percent(after.accuracy)],
                  ["Review", before.review, after.review],
                  ["Abstain", before.abstain, after.abstain],
                  ["Manual", percent(before.manualShare), percent(after.manualShare)],
                  ["Model time", prettySeconds(before.seconds), prettySeconds(after.seconds)],
                ].map(([label, a, b]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{a}</td>
                    <td>{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <strong>
              Gained {gained.length} · Lost {lost.length} · Net {net > 0 ? "+" : ""}
              {net}
            </strong>
            {transitions.length > 0 && (
              <details>
                <summary>
                  {rule(gate)} changes ({transitions.length})
                </summary>
                <ul>
                  {transitions.map(({ id, from, to, contextLine, detailLine }) => (
                    <li key={id}>
                      <b>
                        {id} · {to === "correct" ? "Gain" : "Loss"}
                      </b>
                      <span>
                        {from} → {to}
                      </span>
                      <div>
                        <a
                          href={`${repository}/blob/main/${predictions}#L${contextLine}`}
                          aria-label={`Paragraph L${contextLine} · ${id}`}
                        >
                          Paragraph L{contextLine}
                        </a>
                        <a
                          href={`${repository}/blob/main/${predictions}#L${detailLine}`}
                          aria-label={`Close-up L${detailLine} · ${id}`}
                        >
                          Close-up L{detailLine}
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </div>
      <p>
        <strong>Both views</strong> in the field results is a separate test. It compares the first
        prompt on each crop, requiring two image passes. Its direct baseline uses the paragraph alone.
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

function Ranking({ report }: { report: Report }) {
  return (
    <details>
      <summary>Does the choice of ranking score matter?</summary>
      <p>
        We tried another way to rank first answers after seeing five sets, before reading the Goa
        answers. For each sample, keep the same number of answers as agreement alone. Compare the
        planned minimum token gap with the average log probability of the answer tokens. Higher scores
        come first. Both rankings use one prompt; agreement requires two readings.
      </p>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="First-answer ranking">
        <table>
          <caption className="sr">Errors at the same accepted count as agreement</caption>
          <thead>
            <tr>
              <th scope="col">Sample</th>
              <th scope="col">Accepted</th>
              <th scope="col">Agreement errors</th>
              <th scope="col">Min gap errors</th>
              <th scope="col">Mean log probability errors</th>
            </tr>
          </thead>
          <tbody>
            {order.map((id) => {
              const table = report.tables[id];
              if (!table) return null;
              const planned = table.budget[0];
              const alternate = report.meanLog[id]![0];
              return (
                <tr key={id}>
                  <th scope="row">{catalog[id].title}</th>
                  <td>{planned.accepted}</td>
                  <td>{planned.errors}</td>
                  <td>{planned.rankedErrors}</td>
                  <td>{alternate.rankedErrors}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        On the original synthetic set and ChartQA, agreement made one fewer error than ranking by
        minimum gap. Ranking by mean log probability closed both gaps. This retrospective comparison
        didn’t change the desk rules. Replay shows both rankings for every cutoff.
      </p>
      <a className="textlink" href={`${repository}/tree/main/evaluation#ranking-sensitivity`}>
        Ranking method and limits <ArrowUpRight size={16} />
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
      <Ranking report={report} />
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
            <p>
              <strong>The numbers can give the field away.</strong> After the run we found a shortcut.
              Given all four amounts transcribed correctly, sort them and pick the unique middle amount
              ending in a nonzero digit. This identifies 29 of 30 visible targets without headings.
              Neither middle amount qualifies on the other record. We don’t know whether Patram used
              this pattern.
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
